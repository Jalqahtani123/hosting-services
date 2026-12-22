import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkPortChoice } from "@/lib/port-choice";
import { portPoolConfig } from "@/lib/ports";
import { versionsForKey } from "@/lib/plan-software";

const h = vi.hoisted(() => {
  const prisma: Record<string, unknown> = {
    siteSettings: { findUniqueOrThrow: vi.fn(async () => ({ currency: "QAR", maxOrderAmount: null, domainSuffix: "example.test" })) },
    server: {
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => null),
      create: vi.fn(async () => ({ id: "s1", numericIp: "1.2.3.4", port: 25600 })),
    },
    node: {
      findMany: vi.fn(async () => [{ id: "n1", name: "node1", provisioner: "DOCKER", publicIp: "1.2.3.4", portRangeFrom: 25600, portRangeTo: 25699 }]),
    },
    walletTransaction: { update: vi.fn(async () => ({})) },
  };
  prisma.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return {
    prisma,
    allocatePorts: vi.fn(async () => ({ port: 25600, bedrockPort: 19160 })),
    adjustWallet: vi.fn(async () => ({ id: "w1" })),
    requireUser: vi.fn(async () => ({ id: "u1", name: "Tester", email: "t@example.test", role: "CUSTOMER" })),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.prisma }));
vi.mock("@/lib/session", () => ({ requireUser: h.requireUser, isStaff: () => false }));
vi.mock("@/lib/capacity", () => ({
  getCapacity: vi.fn(async () => ({
    maxSlots: 10, maxRamGb: 64, usedSlots: 0, usedRamGb: 0, remainingSlots: 10, remainingRamGb: 64, outOfStock: false,
    spots: { max: 10, used: 0, remaining: 10 }, diskPaused: false, ramPaused: false,
    nodes: [{ id: "n1", name: "node1", status: "ONLINE", maxSlots: 10, maxRamGb: 64, usedSlots: 0, usedRamGb: 0, remainingSlots: 10, remainingRamGb: 64 }],
  })),
}));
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

import { checkPort, placeOrder, type OrderInput } from "@/actions/order";

const VERSION = versionsForKey("PAPER")[0];
const base = (over: Partial<OrderInput> = {}): OrderInput => ({
  name: "Edge Test Server",
  ramGb: 6,
  extras: undefined,
  packageId: null,
  software: "PAPER",
  version: VERSION,
  presetId: null,
  addressMode: "shared",
  subdomain: undefined,
  port: null,
  promoCode: undefined,
  ...over,
});

beforeEach(() => {
  h.allocatePorts.mockClear();
  h.adjustWallet.mockClear();
  h.requireUser.mockResolvedValue({ id: "u1", name: "Tester", email: "t@example.test", role: "CUSTOMER" } as never);
});

const pool = portPoolConfig({});
const none = { tcp: [] as number[], udp: [] as number[] };

describe("port boundaries (pure checkPortChoice)", () => {
  it.each([
    ["JAVA", 25565, "out_of_range"],
    ["JAVA", 25599, "out_of_range"],
    ["JAVA", 25600, "available"],
    ["JAVA", 25699, "available"],
    ["JAVA", 25700, "out_of_range"],
    ["JAVA", 0, "out_of_range"],
    ["JAVA", -1, "out_of_range"],
    ["JAVA", 1.5, "out_of_range"],
    ["JAVA", Number.NaN, "out_of_range"],
    ["JAVA", Number.POSITIVE_INFINITY, "out_of_range"],
    ["JAVA", 99_999_999_999, "out_of_range"],
    ["BEDROCK", 19129, "out_of_range"],
    ["BEDROCK", 19130, "out_of_range"],
    ["BEDROCK", 19159, "out_of_range"],
    ["BEDROCK", 19160, "available"],
    ["BEDROCK", 19259, "available"],
    ["BEDROCK", 19260, "out_of_range"],
    ["BEDROCK", 0, "out_of_range"],
    ["BEDROCK", Number.NaN, "out_of_range"],
  ] as const)("%s %s -> %s", (edition, port, state) => {
    expect(checkPortChoice({ edition, port }, pool, none).state).toBe(state);
  });

  it("explains the 19130-19159 gap with the real pool range", () => {
    const r = checkPortChoice({ edition: "BEDROCK", port: 19140 }, pool, none);
    expect(r.message).toBe("Out of range, use 19160-19259 (UDP)");
    expect(r.javaPort).toBeNull();
  });

  it("maps a Bedrock choice to the paired Java port and rejects a Java port used by its pair", () => {
    expect(checkPortChoice({ edition: "BEDROCK", port: 19160 }, pool, none)).toMatchObject({ state: "available", javaPort: 25600, bedrockPort: 19160 });
    // Java 25601 is free, but the paired Bedrock 19161 is taken.
    expect(checkPortChoice({ edition: "JAVA", port: 25601 }, pool, { tcp: [], udp: [19161] }).state).toBe("in_use");
    // Bedrock 19162 is free, but the paired Java 25602 is taken.
    expect(checkPortChoice({ edition: "BEDROCK", port: 19162 }, pool, { tcp: [25602], udp: [] }).state).toBe("in_use");
  });

  it("never throws for junk input and returns a message", () => {
    for (const port of [Number.NaN, Number.NEGATIVE_INFINITY, -0, 2 ** 60] as number[]) {
      const r = checkPortChoice({ edition: "JAVA", port }, pool, none);
      expect(r.state).toBe("out_of_range");
      expect(r.message.length).toBeGreaterThan(0);
    }
  });
});

describe("checkPort server action", () => {
  it("returns an out-of-range result, not a throw, for junk numbers", async () => {
    for (const port of [0, -1, 1.5, Number.NaN, "25610abc" as unknown as number, null as unknown as number, undefined as unknown as number]) {
      const r = await checkPort("JAVA", port);
      expect(r.state).toBe("out_of_range");
    }
  });

  it("accepts a numeric string from the client and checks it", async () => {
    expect((await checkPort("JAVA", "25610" as unknown as number)).state).toBe("available");
  });

  it("rejects an unknown edition with a clear message instead of guessing Bedrock rules", async () => {
    const r = await checkPort("FOO" as never, 25610);
    expect(r.state).toBe("out_of_range");
    expect(r.message).toMatch(/Java \(TCP\) or Bedrock \(UDP\)/);
  });

  it("reports an in-use port from the database", async () => {
    h.prisma.server = { findMany: vi.fn(async () => [{ port: 25610, bedrockPort: 19170 }]) } as never;
    expect((await checkPort("JAVA", 25610)).state).toBe("in_use");
    expect((await checkPort("BEDROCK", 19170)).state).toBe("in_use");
    h.prisma.server = { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({ id: "s1", numericIp: "1.2.3.4", port: 25600 })) } as never;
  });

  it("answers anonymous callers with a typed auth_required result and never redirects or throws", async () => {
    h.requireUser.mockRejectedValueOnce(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" }));
    const r = await checkPort("JAVA", 25600);
    expect(r.state).toBe("auth_required");
    expect(r.javaPort).toBeNull();
  });
});

describe("placeOrder port handling", () => {
  it("rejects an explicit port 0 instead of silently picking the next free port", async () => {
    const r = await placeOrder(base({ port: 0 }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Port 0: Out of range, use 25600-25699 \(TCP\)/);
    expect(h.allocatePorts).not.toHaveBeenCalled();
  });

  it("rejects a Java port below the pool and a negative port cleanly", async () => {
    for (const port of [25565, -1]) {
      const r = await placeOrder(base({ port }));
      expect(r.ok).toBe(false);
    }
    expect(h.allocatePorts).not.toHaveBeenCalled();
  });

  it("rejects a Bedrock-native port in the 19130-19159 gap for a native Bedrock build", async () => {
    const r = await placeOrder(base({ software: "BEDROCK" as never, version: versionsForKey("BEDROCK")[0] ?? "LATEST", port: 19140 }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/19140: Out of range, use 19160-19259 \(UDP\)/);
  });

  it("with no port, places the order on the next free port (happy path still works)", async () => {
    const r = await placeOrder(base({ port: null }));
    expect(r).toMatchObject({ ok: true });
    expect(h.allocatePorts).toHaveBeenCalledTimes(1);
  });

  it("never throws for junk RAM or extras and returns a failure", async () => {
    const cases: Partial<OrderInput>[] = [
      { ramGb: "abc" },
      { ramGb: Number.NaN },
      { ramGb: Number.POSITIVE_INFINITY },
      { ramGb: -5 },
      { ramGb: 2.5 },
      { extras: "vcpu=2" as unknown as object },
      { extras: [1, 2] as unknown as object },
      { extras: { vcpu: -1 } },
      { extras: { vcpu: "3" } as unknown as object },
    ];
    for (const c of cases) {
      const r = await placeOrder(base(c));
      expect(r.ok).toBe(false);
    }
  });

  it("clamps an absurd RAM request to the plan maximum instead of ordering it at face value", async () => {
    const r = await placeOrder(base({ ramGb: 1e12 }));
    expect(r.ok).toBe(true);
    const created = (h.prisma.server as { create: { mock: { calls: unknown[][] } } }).create.mock.calls.at(-1)?.[0] as { data: { ramGb: number; monthlyPrice: number } } | undefined;
    expect(created).toBeDefined();
    expect(created!.data.ramGb).toBe(16);
    expect(created!.data.monthlyPrice).toBe(16 * 500);
  });

  it("ignores client-supplied prices, they cannot change the charge", async () => {
    const r = await placeOrder({ ...base({ ramGb: 2 }), monthlyPrice: 1, total: 0, amount: 1 } as unknown as OrderInput);
    expect(r.ok).toBe(true);
    // adjustWallet(tx, { amount, ... }): the charge is the server-side quote (2 GB × 5 QAR), never the client's numbers.
    const call = (h.adjustWallet.mock.calls as unknown[][]).at(-1)?.[1] as { amount: number } | undefined;
    expect(call?.amount).toBe(-(2 * 5 * 100));
  });
});
