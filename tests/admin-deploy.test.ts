import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PLAN_CONFIG } from "@/lib/plan-config";
import { billingTerms, deployForbidden, deploySchema, fundsShortfall, normalizeCustomerQuery, resolveDeploySpec, softwareProblem, toCustomerHit } from "@/lib/admin-deploy";
import type { StorePackage } from "@/lib/packages";

const h = vi.hoisted(() => {
  const cap = {
    maxSlots: 10, maxRamGb: 24, usedSlots: 0, usedRamGb: 0, remainingSlots: 10, remainingRamGb: 16, outOfStock: false,
    spots: { max: 10, used: 0, remaining: 10 }, diskPaused: false, ramPaused: false,
    nodes: [{ id: "n1", name: "node1", status: "ONLINE", maxSlots: 10, maxRamGb: 24, usedSlots: 0, usedRamGb: 0, remainingSlots: 10, remainingRamGb: 16 }],
  };
  const state = { balance: 10_000, proxies: false, walletOk: true };
  const prisma: Record<string, unknown> = {
    user: { findUnique: vi.fn(async () => ({ id: "u2", email: "c@example.test", name: "Cust", walletBalance: state.balance })) },
    node: { findMany: vi.fn(async () => [{ id: "n1", name: "node1", provisioner: "DOCKER", publicIp: "1.2.3.4" }]) },
    server: { findFirst: vi.fn(async () => null), create: vi.fn(async (a: { data: Record<string, unknown> }) => ({ id: "s1", ...a.data })) },
    walletTransaction: { update: vi.fn(async () => ({})) },
  };
  prisma.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return {
    cap, state, prisma,
    adjustWallet: vi.fn(async () => { if (!state.walletOk) throw new (await import("@/lib/wallet")).InsufficientFundsError(); return { id: "w1" }; }),
    audit: vi.fn(async () => undefined),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: h.prisma }));
vi.mock("@/lib/capacity", () => ({ getCapacity: vi.fn(async () => h.cap) }));
vi.mock("@/lib/plan-config-server", async () => {
  const pc = await import("@/lib/plan-config");
  return {
    getPlanConfig: async () => ({ ...pc.DEFAULT_PLAN_CONFIG, allowedSoftware: h.state.proxies ? [...pc.DEFAULT_PLAN_CONFIG.allowedSoftware, "VELOCITY"] : pc.DEFAULT_PLAN_CONFIG.allowedSoftware }),
    getPackages: async () => [],
  };
});
vi.mock("@/lib/settings", () => ({ getSettings: async () => ({ gracePeriodDays: 3, currency: "QAR" }) }));
vi.mock("@/lib/server-slug-check", () => ({ checkServerSlug: vi.fn(async () => ({ available: true })) }));
vi.mock("@/lib/servers", () => ({
  allocatePorts: vi.fn(async () => ({ port: 25600, bedrockPort: 19160 })),
  loadServer: vi.fn(async () => ({})),
  powerServer: vi.fn(async () => undefined),
  provisionServer: vi.fn(async () => undefined),
  provisioningReady: vi.fn(async () => ({ ok: true })),
  subdomainAvailable: vi.fn(async () => ({ available: true })),
}));
vi.mock("@/lib/port-scan", () => ({ liveUsedPorts: vi.fn(async () => ({ tcp: [], udp: [] })) }));
vi.mock("@/lib/modrinth", () => ({ installModrinth: vi.fn() }));
vi.mock("@/lib/dns", () => ({ syncDnsBounded: vi.fn(async () => undefined) }));
vi.mock("@/lib/discord-roles", () => ({ syncDiscordRole: vi.fn(async () => undefined) }));
vi.mock("@/lib/notify", () => ({ notifyUser: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ audit: h.audit }));
vi.mock("@/lib/wallet", async (orig) => ({ ...(await orig<typeof import("@/lib/wallet")>()), adjustWallet: h.adjustWallet }));
vi.mock("@/lib/lifecycle", () => ({ BILLING_PERIOD_DAYS: 30 }));

import { deployServerForCustomer } from "@/lib/admin-deploy-service";

const admin = { id: "a1", role: "ADMIN" } as never;
const staff = { id: "s9", role: "STAFF" } as never;
const input = { ownerId: "u2", name: "Deployed One", ramGb: 4, vcpu: 2, diskGb: 40, software: "PAPER" as const, version: "1.21.11", billingMode: "CHARGE_WALLET" as const };
const createData = () => (h.prisma.server as { create: ReturnType<typeof vi.fn> }).create.mock.calls[0][0].data;

beforeEach(() => {
  vi.clearAllMocks();
  h.state.balance = 10_000;
  h.state.proxies = false;
  h.state.walletOk = true;
});

describe("pure deploy logic", () => {
  const pkg: StorePackage = { id: "p1", name: "Pro", nameAr: "", description: "", priceMinor: 6000, ramGb: 6, vcpu: 3, maxPlayers: 60, storageGb: 60, sortOrder: 0, visible: false };

  it("only the ADMIN role may deploy", () => {
    expect(deployForbidden("ADMIN")).toBeNull();
    expect(deployForbidden("STAFF")).toMatchObject({ status: 403 });
    expect(deployForbidden("USER")).toMatchObject({ status: 403 });
    expect(deployForbidden(undefined)).toMatchObject({ status: 403 });
  });

  it("package spec and price come from the package row, ignoring client resources", () => {
    const r = resolveDeploySpec({ planId: "p1", ramGb: 1, vcpu: 1, diskGb: 1 }, [pkg], DEFAULT_PLAN_CONFIG);
    expect(r).toMatchObject({ ok: true, spec: { ramGb: 6, cpuCores: 3, storageGb: 60, monthlyMinor: 6000, packageId: "p1" } });
    expect(resolveDeploySpec({ planId: "gone" }, [pkg], DEFAULT_PLAN_CONFIG)).toMatchObject({ ok: false });
  });

  it("custom price follows the plan formula and is bounded by the admin limits", () => {
    const ok = resolveDeploySpec({ ramGb: 4, vcpu: 3, diskGb: 40 }, [], DEFAULT_PLAN_CONFIG);
    expect(ok).toMatchObject({ ok: true, spec: { monthlyMinor: 2000, ramGb: 4, cpuCores: 3, storageGb: 40 } });
    expect(resolveDeploySpec({ ramGb: 999, vcpu: 2, diskGb: 20 }, [], DEFAULT_PLAN_CONFIG)).toMatchObject({ ok: false });
    expect(resolveDeploySpec({ ramGb: 4, vcpu: 0, diskGb: 20 }, [], DEFAULT_PLAN_CONFIG)).toMatchObject({ ok: false });
    expect(resolveDeploySpec({ ramGb: 4, vcpu: 2 }, [], DEFAULT_PLAN_CONFIG)).toMatchObject({ ok: false });
    const priced = resolveDeploySpec({ ramGb: 4, vcpu: 10, diskGb: 100 }, [], { ...DEFAULT_PLAN_CONFIG, extraVcpuPriceQar: 2, extraDiskPriceQar: 0.5 });
    expect(priced.ok && priced.spec.monthlyMinor).toBeGreaterThan(2000);
    expect(Number.isInteger(priced.ok && priced.spec.monthlyMinor)).toBe(true);
  });

  it("billing modes write the right terms", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const o = { now, periodDays: 30, graceDays: 3 };
    expect(billingTerms("CHARGE_WALLET", 2000, o)).toMatchObject({ chargeMinor: 2000, monthlyPrice: 2000, billingState: "ACTIVE", autoRenew: true });
    expect(billingTerms("COMP", 2000, o)).toMatchObject({ chargeMinor: 0, monthlyPrice: 0, expiresAt: null, autoRenew: false });
    const p = billingTerms("PENDING_INVOICE", 2000, o);
    expect(p).toMatchObject({ chargeMinor: 0, monthlyPrice: 2000, billingState: "GRACE_PERIOD", expiresAt: now });
    expect(p.graceEndsAt!.getTime()).toBe(now.getTime() + 3 * 86_400_000);
  });

  it("shortfall is never negative", () => {
    expect(fundsShortfall(500, 2000)).toBe(1500);
    expect(fundsShortfall(5000, 2000)).toBe(0);
    expect(fundsShortfall(-100, 0)).toBe(0);
  });

  it("proxies are gated by the allowed-software list; versions must exist", () => {
    expect(softwareProblem("VELOCITY", "3.4.0", DEFAULT_PLAN_CONFIG)).toMatch(/Proxies are disabled/);
    expect(softwareProblem("VELOCITY", "3.4.0", { allowedSoftware: [...DEFAULT_PLAN_CONFIG.allowedSoftware, "VELOCITY"] })).toBeNull();
    expect(softwareProblem("PAPER", "0.0.1", DEFAULT_PLAN_CONFIG)).toMatch(/version/i);
    expect(softwareProblem("PAPER", "1.21.11", DEFAULT_PLAN_CONFIG)).toBeNull();
  });

  it("schema rejects bad billing modes and short names", () => {
    expect(deploySchema.safeParse({ ...input, billingMode: "FREE" }).success).toBe(false);
    expect(deploySchema.safeParse({ ...input, name: "ab" }).success).toBe(false);
    expect(deploySchema.safeParse(input).success).toBe(true);
  });
});

describe("customer search never leaks secrets", () => {
  it("maps only id, name, email and wallet", () => {
    const row = { id: "u1", name: "A", email: "a@x.test", walletBalance: 5, passwordHash: "$2b$secret", totpSecret: "JBSW", role: "ADMIN", lastIp: "9.9.9.9" } as never;
    const hit = toCustomerHit(row);
    expect(Object.keys(hit).sort()).toEqual(["email", "id", "name", "walletMinor"]);
    expect(JSON.stringify(hit)).not.toMatch(/secret|JBSW|9\.9\.9\.9|passwordHash/);
  });

  it("ignores queries that are too short and caps long ones", () => {
    expect(normalizeCustomerQuery("a")).toBeNull();
    expect(normalizeCustomerQuery("  ")).toBeNull();
    expect(normalizeCustomerQuery("x".repeat(500))).toHaveLength(80);
  });

  it("the search action selects only whitelisted columns and takes at most 8", async () => {
    vi.resetModules();
    const findMany = vi.fn(async (..._a: unknown[]) => []);
    vi.doMock("@/lib/prisma", () => ({ prisma: { user: { findMany } } }));
    vi.doMock("@/lib/session", () => ({ requireUser: async () => ({ id: "a1", role: "ADMIN" }) }));
    const { searchDeployCustomers } = await import("@/actions/admin/deploy");
    await searchDeployCustomers("alice");
    const arg = findMany.mock.calls[0][0] as { select: Record<string, boolean>; take: number };
    expect(Object.keys(arg.select).sort()).toEqual(["email", "id", "name", "walletBalance"]);
    expect(arg.take).toBe(8);
    vi.doMock("@/lib/session", () => ({ requireUser: async () => ({ id: "s9", role: "STAFF" }) }));
    vi.resetModules();
    const again = await import("@/actions/admin/deploy");
    const denied = await again.searchDeployCustomers("alice");
    expect(denied.ok).toBe(false);
    expect(findMany).toHaveBeenCalledTimes(1);
  });
});

describe("deployServerForCustomer", () => {
  it("refuses staff and creates nothing", async () => {
    expect(await deployServerForCustomer(staff, input)).toMatchObject({ ok: false, status: 403 });
    expect((h.prisma.server as { create: unknown }).create).not.toHaveBeenCalled();
  });

  it("CHARGE_WALLET debits the customer once at the recomputed price, audited", async () => {
    const r = await deployServerForCustomer(admin, { ...input, ramGb: 4 });
    expect(r).toMatchObject({ ok: true });
    expect(h.adjustWallet).toHaveBeenCalledTimes(1);
    expect(h.adjustWallet).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ userId: "u2", amount: -2000, type: "SERVER_PURCHASE", actorId: "a1" }));
    expect(createData()).toMatchObject({ ownerId: "u2", monthlyPrice: 2000, billingState: "ACTIVE", port: 25600 });
    expect(h.audit).toHaveBeenCalledWith("a1", "server.admin_deploy", expect.anything(), expect.objectContaining({ billingMode: "CHARGE_WALLET", charged: 2000 }), expect.anything());
  });

  it("insufficient funds: clear error, nothing created, no debit", async () => {
    h.state.balance = 500;
    const r = await deployServerForCustomer(admin, input);
    expect(r).toMatchObject({ ok: false, status: 402 });
    expect((r as { error: string }).error).toMatch(/Insufficient funds/);
    expect((h.prisma.server as { create: unknown }).create).not.toHaveBeenCalled();
    expect(h.adjustWallet).not.toHaveBeenCalled();
  });

  it("insufficient funds raised inside the transaction (race) still fails cleanly", async () => {
    h.state.walletOk = false;
    const r = await deployServerForCustomer(admin, input);
    expect(r).toMatchObject({ ok: false, status: 402 });
  });

  it("COMP is free: no debit, price 0, no expiry, audit records the mode", async () => {
    h.state.balance = 0;
    const r = await deployServerForCustomer(admin, { ...input, billingMode: "COMP", note: "giveaway" });
    expect(r).toMatchObject({ ok: true });
    expect(h.adjustWallet).not.toHaveBeenCalled();
    expect(createData()).toMatchObject({ monthlyPrice: 0, expiresAt: null, autoRenew: false });
    expect(h.audit).toHaveBeenCalledWith("a1", "server.admin_deploy", expect.anything(), expect.objectContaining({ billingMode: "COMP", charged: 0, note: "giveaway" }), expect.anything());
  });

  it("PENDING_INVOICE is unpaid: grace state with a deadline, no debit, works with an empty wallet", async () => {
    h.state.balance = 0;
    const r = await deployServerForCustomer(admin, { ...input, billingMode: "PENDING_INVOICE" });
    expect(r).toMatchObject({ ok: true });
    expect(h.adjustWallet).not.toHaveBeenCalled();
    expect(createData()).toMatchObject({ billingState: "GRACE_PERIOD", monthlyPrice: 2000 });
    expect(createData().graceEndsAt).toBeInstanceOf(Date);
  });

  it("a proxy is refused unless enabled in the plan settings", async () => {
    const blocked = await deployServerForCustomer(admin, { ...input, software: "VELOCITY", version: "3.4.0" });
    expect(blocked).toMatchObject({ ok: false });
    expect((blocked as { error: string }).error).toMatch(/Proxies are disabled/);
    expect((h.prisma.server as { create: unknown }).create).not.toHaveBeenCalled();
    h.state.proxies = true;
    expect(await deployServerForCustomer(admin, { ...input, software: "VELOCITY", version: "3.4.0" })).toMatchObject({ ok: true });
  });
});
