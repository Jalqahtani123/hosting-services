import { beforeEach, describe, expect, it, vi } from "vitest";
import { versionsForKey } from "@/lib/plan-software";

const h = vi.hoisted(() => {
  const prisma: Record<string, unknown> = {
    siteSettings: { findUniqueOrThrow: vi.fn(async () => ({ currency: "QAR", maxOrderAmount: null, domainSuffix: "example.test" })) },
    server: { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({ id: "s1", numericIp: "1.2.3.4", port: 25600 })) },
    node: { findMany: vi.fn(async () => [{ id: "n1", name: "node1", provisioner: "DOCKER", publicIp: "1.2.3.4", portRangeFrom: 25600, portRangeTo: 25699 }]) },
    walletTransaction: { update: vi.fn(async () => ({})) },
  };
  prisma.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return {
    prisma,
    getCapacity: vi.fn(),
    allocatePorts: vi.fn(async () => ({ port: 25600, bedrockPort: 19160 })),
    adjustWallet: vi.fn(async () => ({ id: "w1" })),
    requireUser: vi.fn(async () => ({ id: "u1", name: "Tester", email: "t@example.test", role: "CUSTOMER" })),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.prisma }));
vi.mock("@/lib/session", () => ({ requireUser: h.requireUser, isStaff: () => false }));
vi.mock("@/lib/capacity", () => ({ getCapacity: h.getCapacity }));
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
  subdomainAvailable: vi.fn(async () => ({ available: true })),
}));
vi.mock("@/lib/port-scan", () => ({ liveUsedPorts: vi.fn(async () => ({ tcp: [], udp: [] })) }));
vi.mock("@/lib/wallet", () => ({ adjustWallet: h.adjustWallet, InsufficientFundsError: class extends Error {} }));
vi.mock("@/lib/modrinth", () => ({ installModrinth: vi.fn(async () => undefined) }));
vi.mock("@/lib/dns", () => ({ syncDnsBounded: vi.fn(async () => undefined) }));
vi.mock("@/lib/referrals", () => ({ notifyReferral: vi.fn(async () => undefined), rewardReferralInTx: vi.fn(async () => null), attachReferral: vi.fn() }));
vi.mock("@/lib/discord-roles", () => ({ syncDiscordRole: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/discord", () => ({ notifyDiscord: vi.fn(async () => undefined) }));
vi.mock("@/lib/scheduler", () => ({ BILLING_PERIOD_DAYS: 30 }));

import { placeOrder, type OrderInput } from "@/actions/order";

const order: OrderInput = {
  name: "Edge Test Server", ramGb: 6, extras: undefined, packageId: null, software: "PAPER", version: versionsForKey("PAPER")[0],
  presetId: null, addressMode: "shared", subdomain: undefined, port: null, promoCode: undefined,
};
const capacity = (spots: { max: number; used: number; remaining: number }, ramGb = 64) => ({
  maxSlots: 10, maxRamGb: 64, usedSlots: 0, usedRamGb: 0, remainingSlots: spots.remaining, remainingRamGb: ramGb, outOfStock: spots.remaining === 0,
  spots, diskPaused: false, ramPaused: false,
  nodes: [{ id: "n1", name: "node1", status: "ONLINE", maxSlots: 10, maxRamGb: 64, usedSlots: 0, usedRamGb: ramGb === 64 ? 0 : 64 - ramGb, remainingSlots: spots.remaining, remainingRamGb: ramGb }],
});
const errorOf = (r: unknown) => (r as { ok: boolean; error?: string });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("placeOrder capacity messages", () => {
  const notCharged = () => {
    expect((h.prisma.server as { create: ReturnType<typeof vi.fn> }).create).not.toHaveBeenCalled();
    expect(h.adjustWallet).not.toHaveBeenCalled();
  };
  it("full with a limit keeps the ratio and no redundant prefix", async () => {
    h.getCapacity.mockResolvedValue(capacity({ max: 1, used: 1, remaining: 0 }));
    const r = errorOf(await placeOrder(order));
    expect(r.ok).toBe(false);
    expect(r.error).toBe("Currently full (1/1 occupied). Join the waitlist and we'll email you.");
    notCharged();
  });
  it("full with no limit never prints /0 or 'occupied'", async () => {
    h.getCapacity.mockResolvedValue(capacity({ max: 0, used: 2, remaining: 0 }));
    const r = errorOf(await placeOrder(order));
    expect(r.ok).toBe(false);
    expect(r.error).toBe("Currently full. Join the waitlist and we'll email you.");
    expect(r.error).not.toMatch(/\/\s*0|occupied/);
    notCharged();
  });
  it("open spots but too little RAM keeps the RAM message", async () => {
    // the pre-flight read sees plenty of RAM; the locked re-check inside the transaction sees only 2 GB left
    h.getCapacity.mockResolvedValueOnce(capacity({ max: 10, used: 0, remaining: 10 })).mockResolvedValue(capacity({ max: 10, used: 0, remaining: 10 }, 2));
    const r = errorOf(await placeOrder(order));
    expect(r.ok).toBe(false);
    expect(r.error).toBe("Only 2 GB RAM is available right now.");
    expect(r.error).not.toMatch(/Currently full/);
    notCharged();
  });
});
