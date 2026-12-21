import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRIAL_EXPIRED_REASON, trialBadgeText, trialDaysLeft, trialEndsAtFor, customerTrialFields, trialServerSchema } from "@/lib/trial";
import { portPoolConfig } from "@/lib/ports";

const h = vi.hoisted(() => {
  const cap = (ram: number) => ({
    maxSlots: 10, maxRamGb: 24, usedSlots: 0, usedRamGb: 0, remainingSlots: 10, remainingRamGb: ram, outOfStock: false,
    spots: { max: 10, used: 0, remaining: 10 }, diskPaused: false, ramPaused: false,
    nodes: [{ id: "n1", name: "node1", status: "ONLINE", maxSlots: 10, maxRamGb: 24, usedSlots: 0, usedRamGb: 0, remainingSlots: 10, remainingRamGb: ram }],
  });
  const state = { ram: 8, server: null as Record<string, unknown> | null, walletOk: true };
  const prisma: Record<string, unknown> = {
    user: { findUnique: vi.fn(async () => ({ id: "u2", email: "c@example.test", name: "Cust", role: "USER" })) },
    node: { findMany: vi.fn(async () => [{ id: "n1", name: "node1", provisioner: "DOCKER", publicIp: "1.2.3.4" }]) },
    server: {
      findFirst: vi.fn(async (a: { where: { slug?: string } }) => (a.where.slug ? null : state.server)),
      findMany: vi.fn(async () => []),
      create: vi.fn(async (a: { data: Record<string, unknown> }) => ({ id: "s1", ...a.data })),
      update: vi.fn(async () => ({})),
    },
    walletTransaction: { update: vi.fn(async () => ({})) },
  };
  prisma.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return {
    cap, state, prisma,
    allocatePorts: vi.fn(async () => ({ port: 25600, bedrockPort: 19160 })),
    adjustWallet: vi.fn(async () => { if (!state.walletOk) throw new (await import("@/lib/wallet")).InsufficientFundsError(); return { id: "w1" }; }),
    suspendServer: vi.fn(async () => true),
    terminateServer: vi.fn(async () => undefined),
    audit: vi.fn(async () => undefined),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.prisma }));
vi.mock("@/lib/capacity", () => ({ getCapacity: vi.fn(async () => h.cap(h.state.ram)) }));
vi.mock("@/lib/plan-config-server", async () => {
  const pc = await import("@/lib/plan-config");
  return { getPlanConfig: async () => pc.DEFAULT_PLAN_CONFIG, getPackages: async () => [] };
});
vi.mock("@/lib/server-slug-check", () => ({ checkServerSlug: vi.fn(async () => ({ available: true })) }));
vi.mock("@/lib/servers", () => ({
  allocatePorts: h.allocatePorts,
  loadServer: vi.fn(async () => ({})),
  powerServer: vi.fn(async () => undefined),
  provisionServer: vi.fn(async () => undefined),
  provisioningReady: vi.fn(async () => ({ ok: true })),
  suspendServer: h.suspendServer,
  terminateServer: h.terminateServer,
}));
vi.mock("@/lib/port-scan", () => ({ liveUsedPorts: vi.fn(async () => ({ tcp: [], udp: [] })) }));
vi.mock("@/lib/modrinth", () => ({ installModrinth: vi.fn() }));
vi.mock("@/lib/discord-roles", () => ({ syncDiscordRole: vi.fn(async () => undefined) }));
vi.mock("@/lib/notify", () => ({ notifyUser: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ audit: h.audit }));
vi.mock("@/lib/wallet", async (orig) => ({ ...(await orig<typeof import("@/lib/wallet")>()), adjustWallet: h.adjustWallet }));
vi.mock("@/lib/discord", () => ({ notifyDiscord: vi.fn() }));
vi.mock("@/lib/mail", () => ({ sendMail: vi.fn() }));
vi.mock("@/lib/request-origin", () => ({ linkBase: vi.fn(async () => "https://x.test") }));
vi.mock("@/lib/downtime-guard", () => ({ shutdownsPaused: () => false }));

import { notifyUser } from "@/lib/notify";
import { assertTrialAdmin, convertTrialServer, createTrialServer } from "@/lib/trial-service";
import { expireTrials, runLifecycle } from "@/lib/lifecycle";

const admin = { id: "a1", role: "ADMIN" } as never;
const staff = { id: "s9", role: "STAFF" } as never;
const base = { ownerId: "u2", name: "Trial One", ramGb: 4, vcpu: 2, diskGb: 20, backupSlots: 2, maxPlayers: 20, software: "PAPER" as const, version: "1.21.11", freeTrial: true, label: "7-Day Discord Trial", durationDays: 7 as const };

beforeEach(() => {
  vi.clearAllMocks();
  h.state.ram = 8;
  h.state.walletOk = true;
  h.state.server = null;
});

describe("creation", () => {
  it("rejects staff with a 403", async () => {
    expect(assertTrialAdmin(staff as never)).toMatchObject({ ok: false, status: 403 });
    const r = await createTrialServer(staff, base);
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect((h.prisma.server as { create: unknown }).create).not.toHaveBeenCalled();
  });

  it("creates a 0 QAR trial: no wallet debit, trial fields set, audited", async () => {
    const r = await createTrialServer(admin, base);
    expect(r).toMatchObject({ ok: true });
    expect(h.adjustWallet).not.toHaveBeenCalled();
    const data = (h.prisma.server as { create: ReturnType<typeof vi.fn> }).create.mock.calls[0][0].data;
    expect(data).toMatchObject({ ownerId: "u2", isTrial: true, trialLabel: "7-Day Discord Trial", ramGb: 4, vcpuCount: 2, storageGb: 20, backupSlots: 2, maxPlayers: 20, port: 25600, bedrockPort: 19160 });
    expect(data.trialEndsAt).toBeInstanceOf(Date);
    expect(data.expiresAt).toEqual(data.trialEndsAt);
    expect(h.audit).toHaveBeenCalledWith("a1", "server.trial_create", expect.anything(), expect.objectContaining({ charged: 0 }), expect.anything());
  });

  it("rejects RAM that does not fit the remaining pool", async () => {
    h.state.ram = 3;
    const r = await createTrialServer(admin, base);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toMatch(/Not enough RAM/);
    expect((h.prisma.server as { create: unknown }).create).not.toHaveBeenCalled();
  });

  it("shows an intentional denial (capacity changed mid-create) verbatim", async () => {
    const { getCapacity } = await import("@/lib/capacity");
    vi.mocked(getCapacity).mockResolvedValueOnce(h.cap(8) as never).mockResolvedValueOnce(h.cap(1) as never);
    const r = await createTrialServer(admin, base);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toMatch(/Not enough RAM/);
  });

  it("hides unexpected errors behind a generic message and logs them", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    (h.prisma.$transaction as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("connect ECONNREFUSED 10.0.0.5:5432 secret-db"));
    const r = await createTrialServer(admin, base);
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(JSON.stringify(r)).not.toMatch(/ECONNREFUSED|secret-db|10\.0\.0\.5/);
    expect(spy).toHaveBeenCalledWith("[trial] create failed", expect.any(Error));
    spy.mockRestore();
  });

  it("shows allocatePorts' own pool-exhaustion message but hides ORM errors behind the generic one", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    h.allocatePorts.mockRejectedValueOnce(new Error("No free customer ports left on node1 (25600-25699)"));
    expect(await createTrialServer(admin, base)).toMatchObject({ ok: false, error: expect.stringMatching(/No free customer ports left/) });
    const { Prisma } = await import("@prisma/client");
    h.allocatePorts.mockRejectedValueOnce(new Prisma.PrismaClientValidationError("Invalid `prisma.node.findMany()` invocation: secret column", { clientVersion: "x" }));
    const r = await createTrialServer(admin, base);
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(JSON.stringify(r)).not.toMatch(/prisma|secret/i);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("allocates ports only through the customer pool helper, never 25565 or 3084", async () => {
    const pool = portPoolConfig();
    expect(pool.start).toBeGreaterThanOrEqual(25600);
    await createTrialServer(admin, base);
    const port = (h.prisma.server as { create: ReturnType<typeof vi.fn> }).create.mock.calls[0][0].data.port;
    expect([25565, 3084]).not.toContain(port);
    expect(port).toBeGreaterThanOrEqual(25600);
    expect(h.allocatePorts).toHaveBeenCalledWith(expect.anything(), "n1", undefined, expect.anything());
  });

  it("validates input", async () => {
    expect(trialServerSchema.safeParse({ ...base, ramGb: 0 }).success).toBe(false);
    expect(trialServerSchema.safeParse({ ...base, durationDays: 5 }).success).toBe(false);
    expect(trialServerSchema.safeParse({ ...base, durationDays: null }).success).toBe(true);
    expect(await createTrialServer(admin, { ...base, version: "0.1" })).toMatchObject({ ok: false });
  });

  it("No Expiry trial has no end date", async () => {
    await createTrialServer(admin, { ...base, durationDays: null });
    const data = (h.prisma.server as { create: ReturnType<typeof vi.fn> }).create.mock.calls[0][0].data;
    expect(data.trialEndsAt).toBeNull();
    expect(data.expiresAt).toBeNull();
  });
});

describe("expiry and renewals", () => {
  it("suspends expired trials (status only: no delete, ports and subdomain untouched) and is idempotent", async () => {
    const now = new Date("2026-12-20T00:00:00Z");
    const due = { id: "t1", ownerId: "u2", name: "T", trialEndsAt: new Date("2026-12-19T00:00:00Z") };
    const findMany = (h.prisma.server as { findMany: ReturnType<typeof vi.fn> }).findMany;
    findMany.mockResolvedValueOnce([due]);
    expect(await expireTrials(now)).toEqual({ suspended: 1 });
    expect(h.suspendServer).toHaveBeenCalledWith("t1", expect.stringContaining("Free trial ended"), { onlyExpiredTrial: now });
    const where = findMany.mock.calls[0][0].where;
    expect(where.status.notIn).toContain("SUSPENDED");
    expect((h.prisma.server as { update: ReturnType<typeof vi.fn> }).update).not.toHaveBeenCalled();
    findMany.mockResolvedValueOnce([]);
    expect(await expireTrials(now)).toEqual({ suspended: 0 });
    expect(h.suspendServer).toHaveBeenCalledTimes(1);
  });

  it("a lost conversion race is skipped: no notification, no audit, not counted", async () => {
    const now = new Date("2026-12-20T00:00:00Z");
    const findMany = (h.prisma.server as { findMany: ReturnType<typeof vi.fn> }).findMany;
    findMany.mockResolvedValueOnce([{ id: "t1", ownerId: "u2", name: "T", trialEndsAt: new Date("2026-12-19T00:00:00Z") }]);
    h.suspendServer.mockResolvedValueOnce(false);
    expect(await expireTrials(now)).toEqual({ suspended: 0 });
    expect(h.audit).not.toHaveBeenCalled();
    expect(notifyUser).not.toHaveBeenCalled();
  });

  it("lifecycle never renews, graces or deletes a trial server (behaviour, with a where-aware fake)", async () => {
    const trialRows = [
      { id: "t1", ownerId: "u2", name: "T", isTrial: true, billingState: "ACTIVE", monthlyPrice: 3000, expiresAt: new Date("2026-12-01T00:00:00Z"), graceEndsAt: null, status: "STOPPED" },
      { id: "t2", ownerId: "u2", name: "T2", isTrial: true, billingState: "GRACE_PERIOD", monthlyPrice: 3000, expiresAt: new Date("2026-12-01T00:00:00Z"), graceEndsAt: new Date("2026-12-02T00:00:00Z"), status: "STOPPED" },
    ];
    const findMany = (h.prisma.server as { findMany: ReturnType<typeof vi.fn> }).findMany;
    findMany.mockImplementation(async (a: { where: { isTrial?: boolean; billingState?: string; trialEndsAt?: unknown } }) =>
      a.where.trialEndsAt ? [] : trialRows.filter((r) => (a.where.isTrial === undefined || r.isTrial === a.where.isTrial) && (a.where.billingState === undefined || r.billingState === a.where.billingState)),
    );
    const res = await runLifecycle(new Date("2026-12-20T00:00:00Z"));
    findMany.mockImplementation(async () => []);
    expect(res).toMatchObject({ trialsSuspended: 0 });
    expect(h.adjustWallet).not.toHaveBeenCalled();
    expect(h.suspendServer).not.toHaveBeenCalled();
    expect(h.terminateServer).not.toHaveBeenCalled();
  });
});

describe("conversion", () => {
  const trial = { id: "t1", ownerId: "u2", name: "T", isTrial: true, monthlyPrice: 3000, ramGb: 4, status: "SUSPENDED", billingState: "ACTIVE", suspendedReason: TRIAL_EXPIRED_REASON };

  it("debits once at the renewal price, clears trial fields and unsuspends", async () => {
    h.state.server = trial;
    const r = await convertTrialServer("u2", "t1", new Date("2026-12-20T00:00:00Z"));
    expect(r).toMatchObject({ ok: true, data: { price: 3000 } });
    expect(h.adjustWallet).toHaveBeenCalledTimes(1);
    expect(h.adjustWallet).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ userId: "u2", amount: -3000, type: "RENEWAL" }));
    const data = (h.prisma.server as { update: ReturnType<typeof vi.fn> }).update.mock.calls[0][0].data;
    expect(data).toMatchObject({ isTrial: false, trialEndsAt: null, status: "STOPPED", suspendedReason: null, billingState: "ACTIVE" });
    expect(data.expiresAt).toEqual(new Date("2027-01-19T00:00:00Z"));
  });

  it("does not charge twice once converted, nor for other owners", async () => {
    h.state.server = { ...trial, isTrial: false };
    expect(await convertTrialServer("u2", "t1")).toMatchObject({ ok: false });
    h.state.server = null;
    expect(await convertTrialServer("u3", "t1")).toMatchObject({ ok: false, status: 404 });
    expect(h.adjustWallet).not.toHaveBeenCalled();
  });

  it("insufficient funds returns a top-up message and changes nothing", async () => {
    h.state.server = trial;
    h.state.walletOk = false;
    const r = await convertTrialServer("u2", "t1");
    expect(r).toMatchObject({ ok: false, status: 402 });
    expect((r as { error: string }).error).toMatch(/^Insufficient/);
    expect((h.prisma.server as { update: ReturnType<typeof vi.fn> }).update).not.toHaveBeenCalled();
  });
});

describe("customer view", () => {
  it("never exposes the internal label", () => {
    const dto = customerTrialFields({ isTrial: true, trialEndsAt: new Date("2026-12-27T00:00:00Z"), trialLabel: "7-Day Discord Trial" } as never);
    expect(Object.keys(dto).sort()).toEqual(["isTrial", "trialEndsAt"]);
    expect(JSON.stringify(dto)).not.toContain("Discord");
  });

  it("badge text counts whole days left", () => {
    const now = new Date("2026-12-20T00:00:00Z").getTime();
    expect(trialDaysLeft(trialEndsAtFor(new Date(now), 7), now)).toBe(7);
    expect(trialBadgeText(new Date(now + 86_400_000 * 0.5), now)).toBe("Free Trial: 1 day left");
    expect(trialBadgeText(new Date(now - 1000), now)).toBe("Free Trial ended");
    expect(trialBadgeText(null, now)).toBe("Free Trial");
  });
});

