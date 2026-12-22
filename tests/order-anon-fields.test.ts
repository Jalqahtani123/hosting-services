import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { checkPortChoice, portStatusFromServer, PORT_CHECK_FAILED, type PortCheckResult } from "@/lib/port-choice";
import { clientPortPool, portPoolConfig } from "@/lib/ports";
import { DICT } from "@/lib/i18n-dict";

const h = vi.hoisted(() => ({
  requireUser: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    server: { findMany: vi.fn(async () => []) },
    promoCode: { findUnique: vi.fn(async () => null) },
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: h.requireUser, isStaff: () => false }));
vi.mock("@/lib/port-scan", () => ({ liveUsedPorts: vi.fn(async () => ({ tcp: [], udp: [] })) }));
vi.mock("@/lib/server-slug-check", () => ({ checkServerSlug: vi.fn(async () => ({ available: true, slug: "x" })) }));
vi.mock("@/lib/servers", () => ({ subdomainAvailable: vi.fn(async () => ({ available: true })) }));
vi.mock("@/lib/capacity", () => ({ getCapacity: vi.fn() }));
vi.mock("@/lib/plan-config-server", () => ({ getPlanConfig: vi.fn(), getPackages: vi.fn() }));
vi.mock("@/lib/wallet", () => ({ adjustWallet: vi.fn(), InsufficientFundsError: class extends Error {} }));
vi.mock("@/lib/modrinth", () => ({ installModrinth: vi.fn() }));
vi.mock("@/lib/dns", () => ({ syncDnsBounded: vi.fn() }));
vi.mock("@/lib/referrals", () => ({ notifyReferral: vi.fn(), rewardReferralInTx: vi.fn(), attachReferral: vi.fn() }));
vi.mock("@/lib/discord-roles", () => ({ syncDiscordRole: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/discord", () => ({ notifyDiscord: vi.fn() }));
vi.mock("@/lib/scheduler", () => ({ BILLING_PERIOD_DAYS: 30 }));

import { checkPort, checkServerName, checkSubdomain, validatePromo } from "@/actions/order";

const redirectError = () => Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" });
const src = (p: string) => readFileSync(`${process.cwd()}/${p}`, "utf8");

describe("anonymous order fields never redirect", () => {
  beforeEach(() => {
    h.requireUser.mockReset();
    h.requireUser.mockImplementation(async () => { throw redirectError(); });
  });

  const calls: Array<[string, () => Promise<unknown>]> = [
    ["checkPort", () => checkPort("JAVA", 25600)],
    ["checkSubdomain", () => checkSubdomain("abc")],
    ["checkServerName", () => checkServerName("My Server")],
    ["validatePromo", () => validatePromo("NOPE")],
  ];
  it.each(calls)("%s resolves for an anonymous caller", async (_n, call) => {
    await expect(call()).resolves.toBeDefined();
  });

  it("checkPort reports a typed auth_required state", async () => {
    const r = await checkPort("BEDROCK", 19170);
    expect(r.state).toBe("auth_required");
  });
});

describe("anonymous client-side port validation", () => {
  const pool = portPoolConfig();
  const none = { tcp: [], udp: [] };
  it.each([25599, 25565, 3084, 25700, Number("abc")])("rejects Java %s", (port) => {
    expect(checkPortChoice({ edition: "JAVA", port }, pool, none).state).toBe("out_of_range");
  });
  it.each([25600, 25699])("accepts Java %s", (port) => {
    expect(checkPortChoice({ edition: "JAVA", port }, pool, none).state).toBe("available");
  });
  it.each([19159, 19260])("rejects Bedrock %s", (port) => {
    expect(checkPortChoice({ edition: "BEDROCK", port }, pool, none).state).toBe("out_of_range");
  });
  it.each([19160, 19259])("accepts Bedrock %s", (port) => {
    expect(checkPortChoice({ edition: "BEDROCK", port }, pool, none).state).toBe("available");
  });
});

describe("wizard wiring", () => {
  const wizard = src("src/components/order/order-wizard.tsx");
  it("only calls checkPort for signed-in visitors and validates locally otherwise", () => {
    expect(wizard).toContain("const signedIn = wallet !== null;");
    expect(wizard.indexOf("if (!signedIn)")).toBeGreaterThan(-1);
    expect(wizard.indexOf("if (!signedIn)")).toBeLessThan(wizard.indexOf("await checkPort("));
    expect(wizard).toContain("portStatusFromServer(null, false, { edition, port: Number(portInput) }, portPool)");
    expect((wizard.match(/checkPort\(/g) ?? []).length).toBe(1);
  });
  it.each(["configure", "plans"])("the %s page passes only the client-safe pool", (page) => {
    const s = src(`src/app/(store)/${page}/page.tsx`);
    expect(s).toContain("portPool={clientPortPool()}");
    expect(s).not.toContain("portPoolConfig");
  });
  it("the wizard prop type is the client-safe pool (no publicIp)", () => {
    expect(wizard).toContain("portPool: ClientPortPool;");
    expect(wizard).not.toMatch(/publicIp\??:/);
    expect(wizard).not.toMatch(/\bPortPool\b(?<!Client\w*)/);
  });
  it("has an EN and a distinct AR sign-in hint", () => {
    const e = (DICT as Record<string, { en: string; ar: string }>)["cfg.portSignIn"];
    expect(e.en.length).toBeGreaterThan(10);
    expect(e.ar).toMatch(/[\u0600-\u06FF]/);
    expect(e.ar).not.toBe(e.en);
    expect(wizard).toContain('tr("cfg.portSignIn")');
  });
});

describe("clientPortPool", () => {
  it("returns only the four range numbers, never PUBLIC_IP", () => {
    const old = process.env.PUBLIC_IP;
    process.env.PUBLIC_IP = "203.0.113.77-SENTINEL";
    try {
      const pool = clientPortPool();
      expect(Object.keys(pool).sort()).toEqual(["bedrockEnd", "bedrockStart", "end", "start"]);
      expect(JSON.stringify(pool)).not.toContain("SENTINEL");
      expect(JSON.stringify(pool)).not.toContain("publicIp");
    } finally {
      if (old === undefined) delete process.env.PUBLIC_IP; else process.env.PUBLIC_IP = old;
    }
  });
});

describe("portStatusFromServer", () => {
  const pool = clientPortPool();
  const java = (port: number) => ({ edition: "JAVA" as const, port });
  const authRes: PortCheckResult = { state: "auth_required", message: "x", javaPort: null, bedrockPort: null };
  const res = (state: "available" | "in_use" | "out_of_range", message: string): PortCheckResult => ({ state, message, javaPort: 1, bedrockPort: 2 });
  it("anonymous in range shows the sign-in hint", () => expect(portStatusFromServer(null, false, java(25610), pool).state).toBe("signin"));
  it("anonymous out of range is out_of_range", () => expect(portStatusFromServer(null, false, java(99999), pool).state).toBe("out_of_range"));
  it("signed in + auth_required + in range is the generic error, not signin", () => {
    expect(portStatusFromServer(authRes, true, java(25610), pool)).toEqual({ state: "out_of_range", message: PORT_CHECK_FAILED });
  });
  it("signed in + auth_required + 99999 is out_of_range with the range message", () => {
    const r = portStatusFromServer(authRes, true, java(99999), pool);
    expect(r.state).toBe("out_of_range");
    expect(r.message).toMatch(/25600-25699/);
  });
  it("signed in + failed call is the generic error", () => {
    expect(portStatusFromServer(null, true, java(25610), pool)).toEqual({ state: "out_of_range", message: PORT_CHECK_FAILED });
  });
  it.each(["available", "in_use", "out_of_range"] as const)("signed in %s passes through", (st) => {
    expect(portStatusFromServer(res(st, "m"), true, java(25610), pool)).toEqual({ state: st, message: "m" });
  });
});
