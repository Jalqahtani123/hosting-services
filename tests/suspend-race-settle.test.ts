import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  /** The row as the database holds it; conversion can flip it between load and claim. */
  row: { id: "s1", status: "RUNNING", isTrial: true, trialEndsAt: new Date("2026-12-19T00:00:00Z"), provisioner: "MOCK" } as Record<string, unknown>,
  flipBeforeClaim: false,
  power: vi.fn(async () => undefined),
  updates: [] as Record<string, unknown>[],
  // payments
  payment: null as Record<string, unknown> | null,
  paymentUpdates: [] as Record<string, unknown>[],
  txError: null as unknown,
  claimCounts: [] as number[],
  txOptions: [] as unknown[],
  txFailures: [] as unknown[],
  adjust: vi.fn(async () => ({ id: "wt1" })),
}));

vi.mock("@/lib/provisioner", () => ({ getProvisioner: () => ({ power: h.power }), usesLocalFiles: () => false, emptyTelemetry: () => ({}) }));
vi.mock("@/lib/provisioner/docker", () => ({ dockerPing: vi.fn(), rconPassword: vi.fn() }));
vi.mock("@/lib/dns", () => ({ removeServerDns: vi.fn() }));
vi.mock("@/lib/discord-roles", () => ({ syncDiscordRole: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notifyUser: vi.fn() }));
vi.mock("@/lib/crafty", () => ({ craftyConfigured: () => false }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/discord", () => ({ notifyDiscord: vi.fn() }));
vi.mock("@/lib/request-origin", () => ({ requestOrigin: vi.fn() }));
vi.mock("@/lib/skipcash", () => ({ classifyRemote: vi.fn(), createSkipCashPayment: vi.fn(), fetchSkipCashPayment: vi.fn(), splitName: vi.fn() }));
vi.mock("@/lib/wallet", () => ({ adjustWallet: h.adjust }));
vi.mock("@/lib/topup-credit", async (orig) => ({ ...(await orig<typeof import("@/lib/topup-credit")>()), assertWithinCap: vi.fn(async () => undefined) }));
vi.mock("@/lib/prisma", () => {
  const server = {
    findUniqueOrThrow: async () => ({ ...h.row }),
    updateMany: async ({ where }: { where: { isTrial?: boolean; trialEndsAt?: { lte: Date }; status?: { notIn: string[] } } }) => {
      if (h.flipBeforeClaim) h.row = { ...h.row, isTrial: false, trialEndsAt: null };
      const r = h.row as { isTrial: boolean; trialEndsAt: Date | null; status: string };
      const match = (where.isTrial === undefined || r.isTrial === where.isTrial) && (!where.trialEndsAt || (r.trialEndsAt !== null && r.trialEndsAt <= where.trialEndsAt.lte)) && !(where.status?.notIn ?? []).includes(r.status);
      if (match) h.row = { ...h.row, status: "SUSPENDED" };
      return { count: match ? 1 : 0 };
    },
    update: async ({ data }: { data: Record<string, unknown> }) => {
      h.updates.push(data);
      return {};
    },
  };
  const tx = {
    payment: {
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        h.paymentUpdates.push(data);
        return { count: h.claimCounts.length ? h.claimCounts.shift()! : 1 };
      },
      update: async () => ({}),
    },
    walletTransaction: { update: async () => ({}) },
  };
  return {
    prisma: {
      server,
      payment: { findUnique: async () => h.payment, updateMany: tx.payment.updateMany },
      $transaction: async (fn: (t: typeof tx) => Promise<unknown>, options?: unknown) => {
        h.txOptions.push(options);
        if (h.txFailures.length) throw h.txFailures.shift();
        if (h.txError) throw h.txError;
        return fn(tx);
      },
    },
  };
});

import { suspendServer } from "@/lib/servers";
import { notifyUser } from "@/lib/notify";
import { settleOnlinePayment } from "@/lib/payments";
import { TopupError, assertWithinCap } from "@/lib/topup-credit";

const NOW = new Date("2026-12-20T00:00:00Z");

beforeEach(() => {
  h.row = { id: "s1", status: "RUNNING", isTrial: true, trialEndsAt: new Date("2026-12-19T00:00:00Z"), provisioner: "MOCK" };
  h.flipBeforeClaim = false;
  h.updates = [];
  h.paymentUpdates = [];
  h.txError = null;
  h.txOptions = [];
  h.txFailures = [];
  h.claimCounts = [];
  vi.mocked(notifyUser).mockClear();
  h.power.mockClear();
  h.adjust.mockClear();
});

describe("suspendServer claim for expired trials", () => {
  it("suspends and stops a still-expired trial", async () => {
    expect(await suspendServer("s1", "expired", { onlyExpiredTrial: NOW })).toBe(true);
    expect(h.row.status).toBe("SUSPENDED");
    expect(h.power).toHaveBeenCalledWith(expect.anything(), "stop");
  });
  it("skips entirely when the owner converted between load and claim (no stop, no suspension)", async () => {
    h.flipBeforeClaim = true;
    expect(await suspendServer("s1", "expired", { onlyExpiredTrial: NOW })).toBe(false);
    expect(h.row.status).toBe("RUNNING");
    expect(h.power).not.toHaveBeenCalled();
    expect(h.updates).toHaveLength(0);
  });
  it("does not suspend a trial whose time has not run out", async () => {
    h.row.trialEndsAt = new Date("2026-12-25T00:00:00Z");
    expect(await suspendServer("s1", "expired", { onlyExpiredTrial: NOW })).toBe(false);
    expect(h.power).not.toHaveBeenCalled();
  });
  it("an unconditional suspend (admin / billing) still stops and updates the row", async () => {
    expect(await suspendServer("s1", "Account suspended")).toBe(true);
    expect(h.power).toHaveBeenCalled();
    expect(h.updates[0]).toMatchObject({ status: "SUSPENDED", suspendedReason: "Account suspended" });
  });
});

describe("settleOnlinePayment failure handling", () => {
  const input = { provider: "STRIPE" as const, providerRef: "cs_1", paid: true, amount: 5000, currency: "qar" };
  beforeEach(() => {
    h.payment = { id: "p1", userId: "u1", provider: "STRIPE", status: "PENDING", amount: 5000, currency: "QAR" };
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("stores a reported amount only for an amount mismatch", async () => {
    await settleOnlinePayment({ ...input, amount: 4000 });
    expect(h.paymentUpdates[0]).toMatchObject({ status: "FAILED", creditStatus: "PAID_UNCREDITED", reportedAmount: 4000 });
    h.paymentUpdates = [];
    await settleOnlinePayment({ ...input, amount: 5000, currency: "usd" });
    expect(h.paymentUpdates[0]).toMatchObject({ status: "FAILED", creditStatus: "PAID_UNCREDITED", reportedAmount: null });
  });

  it("a transient error is rethrown so the gateway retries, and the row is not marked paid", async () => {
    h.txError = new Error("could not serialize access");
    await expect(settleOnlinePayment(input)).rejects.toThrow(/serialize/);
    expect(h.paymentUpdates).toHaveLength(0);
  });

  it("a deliberate denial (wallet cap) marks the payment PAID_UNCREDITED for the admin audit", async () => {
    vi.mocked(assertWithinCap).mockRejectedValueOnce(new TopupError("above its cap"));
    expect(await settleOnlinePayment(input)).toBe("failed");
    expect(h.adjust).not.toHaveBeenCalled();
    const last = h.paymentUpdates[h.paymentUpdates.length - 1];
    expect(last).toMatchObject({ status: "PAID", creditStatus: "PAID_UNCREDITED" });
    expect(String(last.adminNote)).toMatch(/above its cap/);
  });

  it("settles in a SERIALIZABLE transaction and retries a serialization conflict (P2034)", async () => {
    const { Prisma } = await import("@prisma/client");
    h.txFailures = [new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" })];
    expect(await settleOnlinePayment(input)).toBe("credited");
    expect(h.txOptions).toHaveLength(2);
    expect(h.txOptions.every((o) => (o as { isolationLevel: string }).isolationLevel === "Serializable")).toBe(true);
    expect(h.adjust).toHaveBeenCalledTimes(1);
  });

  it("gives up after repeated serialization conflicts by rethrowing (gateway retries)", async () => {
    const { Prisma } = await import("@prisma/client");
    h.txFailures = Array.from({ length: 3 }, () => new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" }));
    await expect(settleOnlinePayment(input)).rejects.toThrow(/conflict/);
    expect(h.paymentUpdates).toHaveLength(0);
  });

  it("a lost claim (count 0) is a duplicate: no wallet credit, no notification", async () => {
    h.claimCounts = [0];
    expect(await settleOnlinePayment(input)).toBe("duplicate");
    expect(h.adjust).not.toHaveBeenCalled();
    expect(notifyUser).not.toHaveBeenCalled();
  });

  it("an already PAID row is a duplicate without opening a transaction", async () => {
    h.payment = { ...h.payment!, status: "PAID" };
    expect(await settleOnlinePayment(input)).toBe("duplicate");
    expect(h.txOptions).toHaveLength(0);
    expect(h.adjust).not.toHaveBeenCalled();
  });

  it("an unpaid gateway report is ignored", async () => {
    expect(await settleOnlinePayment({ ...input, paid: false })).toBe("ignored");
    expect(h.txOptions).toHaveLength(0);
    expect(h.adjust).not.toHaveBeenCalled();
  });

  it("P2034 on the first attempt, then a lost claim on the retry, never credits twice", async () => {
    const { Prisma } = await import("@prisma/client");
    h.txFailures = [new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" })];
    h.claimCounts = [0];
    expect(await settleOnlinePayment(input)).toBe("duplicate");
    expect(h.adjust).not.toHaveBeenCalled();
    expect(notifyUser).not.toHaveBeenCalled();
  });

  it("a normal payment still credits", async () => {
    expect(await settleOnlinePayment(input)).toBe("credited");
    expect(h.adjust).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ amount: 5000, type: "DEPOSIT" }));
  });
});
