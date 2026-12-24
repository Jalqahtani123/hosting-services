import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const m = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mock surface, typed loosely on purpose
  const tx: Record<string, any> = { walletTopupRequest: { updateMany: vi.fn() } };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mock surface, typed loosely on purpose
  const prisma: Record<string, any> = {
    walletTopupRequest: { count: vi.fn(), create: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), updateMany: vi.fn() },
    ticket: { findFirst: vi.fn() },
    $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
  };
  return {
    tx,
    prisma,
    user: { id: "u1", name: "Sam", email: "cust@example.com", role: "USER", walletBalance: 0 } as Record<string, unknown>,
    requireAdmin: vi.fn(),
    adjustWallet: vi.fn(async () => ({})),
    audit: vi.fn(async () => undefined),
    notifyUser: vi.fn(async () => ({})),
    notifyTopupRequest: vi.fn(),
    createTicket: vi.fn(),
    validate: vi.fn((): string | null => null),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/session", () => ({ requireUser: async () => m.user, requireAdmin: m.requireAdmin }));
vi.mock("@/lib/audit", () => ({ audit: m.audit }));
vi.mock("@/lib/notify", () => ({ notifyUser: m.notifyUser }));
vi.mock("@/lib/settings", () => ({ getSettings: async () => ({ currency: "QAR", brandName: "DriftPVP", discordInviteUrl: "https://discord.gg/driftpvp", minTopUp: 1000 }) }));
vi.mock("@/lib/wallet", () => ({ adjustWallet: m.adjustWallet }));
vi.mock("@/lib/request-origin", () => ({ linkBase: async () => "https://panel.example.test" }));
vi.mock("@/lib/topup", () => ({ validateTopUpAmount: m.validate }));
vi.mock("@/lib/topup-webhook", () => ({ notifyTopupRequest: m.notifyTopupRequest }));
vi.mock("@/actions/tickets", () => ({ createTicket: m.createTicket }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { approveTopupRequestAction, createTopupRequestAction, rejectTopupRequestAction } from "@/actions/topup-requests";
import { TOPUP_CODE_RE } from "@/lib/topup-request";

const row = (o: Record<string, unknown> = {}) => ({ id: "t1", code: "DP-7K3M", userId: "u1", amount: 5000, method: "BANK_TRANSFER", status: "PENDING", user: { email: "cust@example.com" }, ...o });

let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  errSpy = vi.spyOn(console, "error");
  m.requireAdmin.mockResolvedValue({ id: "admin1", role: "ADMIN" });
  m.validate.mockReturnValue(null);
  m.notifyTopupRequest.mockResolvedValue("sent");
  m.prisma.ticket.findFirst.mockResolvedValue(null);
  m.createTicket.mockResolvedValue({ ok: true, data: { id: 42 } });
  m.prisma.walletTopupRequest.count.mockResolvedValue(0);
  m.prisma.walletTopupRequest.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "t1", ...data }));
  m.prisma.walletTopupRequest.findUnique.mockResolvedValue(row());
  m.prisma.walletTopupRequest.findUniqueOrThrow.mockResolvedValue(row());
  m.prisma.walletTopupRequest.updateMany.mockResolvedValue({ count: 1 });
  m.tx.walletTopupRequest.updateMany.mockResolvedValue({ count: 1 });
});

afterEach(() => {
  expect(JSON.stringify(errSpy.mock.calls)).not.toContain("website ticket not opened");
  errSpy.mockRestore();
});

describe("createTopupRequestAction", () => {
  it("creates a PENDING request with a DP-XXXX code and never touches the wallet", async () => {
    const r = await createTopupRequestAction({ method: "BANK_TRANSFER", amountMajor: "50" });
    expect(r.ok).toBe(true);
    const data = m.prisma.walletTopupRequest.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ userId: "u1", amount: 5000, method: "BANK_TRANSFER", status: "PENDING" });
    expect(data.code).toMatch(TOPUP_CODE_RE);
    expect(m.adjustWallet).not.toHaveBeenCalled();
    expect(m.prisma.$transaction).not.toHaveBeenCalled();
    expect(r.ok && r.data).toMatchObject({ email: "cust@example.com", amount: 5000, method: "BANK_TRANSFER", discordUrl: "https://discord.gg/driftpvp", ticket: { ticketId: 42, existing: false } });
    expect(m.createTicket).toHaveBeenCalledTimes(1);
  });

  it("forces PENDING even if the client tries to send a status", async () => {
    await createTopupRequestAction({ method: "BANK_TRANSFER", amountMajor: 20, status: "APPROVED" } as never);
    expect(m.prisma.walletTopupRequest.create.mock.calls[0][0].data.status).toBe("PENDING");
  });

  it("'Ask in ticket' stores no amount", async () => {
    const r = await createTopupRequestAction({ method: "DISCORD_TICKET", askInTicket: true });
    expect(r.ok).toBe(true);
    expect(m.prisma.walletTopupRequest.create.mock.calls[0][0].data.amount).toBeNull();
    expect(r.ok && r.data).toMatchObject({ ticket: null });
    expect(m.createTicket).not.toHaveBeenCalled();
    expect(m.validate).not.toHaveBeenCalled();
  });

  it("sends the Discord notification in the background and a hanging or failing webhook never delays or breaks the request", async () => {
    m.notifyTopupRequest.mockReturnValue(new Promise(() => undefined));
    const r = await Promise.race([createTopupRequestAction({ method: "BANK_TRANSFER", amountMajor: 30 }), new Promise<"timeout">((res) => setTimeout(() => res("timeout"), 500))]);
    expect(r).not.toBe("timeout");
    expect(m.notifyTopupRequest).toHaveBeenCalledTimes(1);
    const [payload, username] = m.notifyTopupRequest.mock.calls[0] as unknown as [Record<string, unknown>, string];
    expect(payload).toMatchObject({ email: "cust@example.com", amountMinor: 3000, adminUrl: "https://panel.example.test/admin" });
    expect(username).toBe("DriftPVP");
  });

  it("retries on a code collision and succeeds with a new code", async () => {
    const dup = new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" });
    m.prisma.walletTopupRequest.create.mockRejectedValueOnce(dup).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "t1", ...data }));
    const r = await createTopupRequestAction({ method: "BANK_TRANSFER", amountMajor: 25 });
    expect(r.ok).toBe(true);
    expect(m.prisma.walletTopupRequest.create).toHaveBeenCalledTimes(2);
  });

  it("rejects bad input, amounts outside the customer's limits, and too many open requests", async () => {
    expect((await createTopupRequestAction({ method: "CASH", amountMajor: 10 })).ok).toBe(false);
    m.validate.mockReturnValue("Minimum top-up is 10 QAR");
    const low = await createTopupRequestAction({ method: "BANK_TRANSFER", amountMajor: 1 });
    expect(!low.ok && low.error).toContain("Minimum");
    m.validate.mockReturnValue(null);
    m.prisma.walletTopupRequest.count.mockResolvedValue(5);
    expect((await createTopupRequestAction({ method: "BANK_TRANSFER", amountMajor: 50 })).ok).toBe(false);
    expect(m.prisma.walletTopupRequest.create).not.toHaveBeenCalled();
  });
});

describe("approveTopupRequestAction (admin only)", () => {
  it("credits the wallet through adjustWallet inside one transaction, marks APPROVED and audits it", async () => {
    const r = await approveTopupRequestAction("t1");
    expect(r.ok).toBe(true);
    expect(m.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(m.prisma.$transaction.mock.calls[0][1]).toMatchObject({ isolationLevel: "Serializable" });
    expect(m.tx.walletTopupRequest.updateMany).toHaveBeenCalledWith({ where: { id: "t1", status: "PENDING" }, data: expect.objectContaining({ status: "APPROVED", resolvedBy: "admin1", amount: 5000 }) });
    expect(m.adjustWallet).toHaveBeenCalledWith(m.tx, expect.objectContaining({ userId: "u1", amount: 5000, type: "DEPOSIT", actorId: "admin1", reference: "DP-7K3M" }));
    expect(m.audit).toHaveBeenCalledWith("admin1", "wallet.topup_approved", { type: "user", id: "u1" }, expect.objectContaining({ code: "DP-7K3M", amount: 5000 }));
    expect(m.notifyUser).toHaveBeenCalled();
  });

  it("a non-admin can never approve: nothing is credited", async () => {
    m.requireAdmin.mockRejectedValueOnce(new Error("NEXT_REDIRECT"));
    expect((await approveTopupRequestAction("t1")).ok).toBe(false);
    expect(m.adjustWallet).not.toHaveBeenCalled();
    expect(m.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("credits at most once: an already-reviewed request, or a lost claim race, adds nothing", async () => {
    m.prisma.walletTopupRequest.findUnique.mockResolvedValue(row({ status: "APPROVED" }));
    expect((await approveTopupRequestAction("t1")).ok).toBe(false);
    m.prisma.walletTopupRequest.findUnique.mockResolvedValue(row());
    m.tx.walletTopupRequest.updateMany.mockResolvedValue({ count: 0 });
    expect((await approveTopupRequestAction("t1")).ok).toBe(false);
    expect(m.adjustWallet).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("an 'ask in ticket' request needs the admin to enter the amount, which is then stored and credited", async () => {
    m.prisma.walletTopupRequest.findUnique.mockResolvedValue(row({ amount: null }));
    expect((await approveTopupRequestAction("t1")).ok).toBe(false);
    expect((await approveTopupRequestAction("t1", 0)).ok).toBe(false);
    expect((await approveTopupRequestAction("t1", -5)).ok).toBe(false);
    expect(m.adjustWallet).not.toHaveBeenCalled();
    const r = await approveTopupRequestAction("t1", 75);
    expect(r.ok).toBe(true);
    expect(m.tx.walletTopupRequest.updateMany.mock.calls[0][0].data.amount).toBe(7500);
    expect(m.adjustWallet).toHaveBeenCalledWith(m.tx, expect.objectContaining({ amount: 7500 }));
  });
});

describe("rejectTopupRequestAction (admin only)", () => {
  it("marks REJECTED with the optional reason, audits it and leaves the wallet untouched", async () => {
    const r = await rejectTopupRequestAction("t1", "  No payment received  ");
    expect(r.ok).toBe(true);
    expect(m.prisma.walletTopupRequest.updateMany).toHaveBeenCalledWith({ where: { id: "t1", status: "PENDING" }, data: expect.objectContaining({ status: "REJECTED", resolvedBy: "admin1", note: "No payment received" }) });
    expect(m.audit).toHaveBeenCalledWith("admin1", "wallet.topup_rejected", { type: "user", id: "u1" }, expect.objectContaining({ code: "DP-7K3M", reason: "No payment received" }));
    expect(m.adjustWallet).not.toHaveBeenCalled();
  });

  it("works without a reason, and is refused for non-admins and already-reviewed requests", async () => {
    expect((await rejectTopupRequestAction("t1")).ok).toBe(true);
    expect(m.prisma.walletTopupRequest.updateMany.mock.calls[0][0].data.note).toBeNull();
    m.requireAdmin.mockRejectedValueOnce(new Error("NEXT_REDIRECT"));
    expect((await rejectTopupRequestAction("t1", "x")).ok).toBe(false);
    m.prisma.walletTopupRequest.updateMany.mockResolvedValue({ count: 0 });
    expect((await rejectTopupRequestAction("t1")).ok).toBe(false);
  });
});
