import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { isSandboxMode } from "@/lib/sandbox-mode";
import { cleanupDemo, DEMO_PLANS, seedDemo, withEnvVar } from "@/lib/demo-mode";
import { isDemoActive } from "@/lib/sandbox-mode";
import { availableGateways } from "@/lib/gateways";

const read = (p: string) => readFileSync(p, "utf8");

describe("sandbox / demo mode detection", () => {
  it("is on for test keys, the SkipCash sandbox URL and DEMO_MODE (SEED_DEMO alias)", () => {
    expect(isSandboxMode({ STRIPE_SECRET_KEY: "sk_test_abc" })).toBe(true);
    expect(isSandboxMode({ SKIPCASH_API_URL: "https://skipcashtest.azurewebsites.net" })).toBe(true);
    expect(isSandboxMode({ DEMO_MODE: "true" })).toBe(true);
    expect(isSandboxMode({ SEED_DEMO: "true" })).toBe(true);
  });
  it("is off for live keys, an empty env and an explicit DEMO_MODE=false (even with test keys)", () => {
    expect(isSandboxMode({})).toBe(false);
    expect(isSandboxMode({ STRIPE_SECRET_KEY: "sk_live_abc", DEMO_MODE: "false" })).toBe(false);
    expect(isSandboxMode({ STRIPE_SECRET_KEY: "sk_test_abc", DEMO_MODE: "false" })).toBe(false);
  });
  it("the admin override beats the environment", () => {
    expect(isDemoActive({ DEMO_MODE: "true" }, true)).toBe(false);
    expect(isDemoActive({ DEMO_MODE: "true" }, false)).toBe(true);
  });
  it("template placeholder keys never switch a gateway on", () => {
    expect(availableGateways({ STRIPE_SECRET_KEY: "sk_test_your_copied_key_here", STRIPE_WEBHOOK_SECRET: "whsec_your_copied_secret_here" })).toEqual([]);
    expect(availableGateways({ STRIPE_SECRET_KEY: "sk_test_51Abc", STRIPE_WEBHOOK_SECRET: "whsec_abc" })).toEqual(["STRIPE"]);
  });
});

describe("demo data", () => {
  it("seeds tagged starter plans only when none exist", async () => {
    const create = vi.fn();
    const prisma = { plan: { count: vi.fn().mockResolvedValue(0), create }, customPlanConfig: { upsert: vi.fn() } };
    expect((await seedDemo(prisma as never, () => {})).plans).toBe(DEMO_PLANS.length);
    expect(create).toHaveBeenCalledTimes(DEMO_PLANS.length);
    expect(create.mock.calls.every((c) => c[0].data.isDemo === true)).toBe(true);
  });
  it("is a no-op when plans exist", async () => {
    const create = vi.fn();
    expect((await seedDemo({ plan: { count: vi.fn().mockResolvedValue(2), create } } as never, () => {})).plans).toBe(0);
    expect(create).not.toHaveBeenCalled();
  });
  it("cleanup deletes only unused demo plans and keeps ones customers use", async () => {
    const deleteMany = vi.fn();
    const updateMany = vi.fn();
    const prisma = { plan: { findMany: vi.fn().mockResolvedValue([{ id: "a", _count: { servers: 0 } }, { id: "b", _count: { servers: 2 } }]), deleteMany, updateMany } };
    expect(await cleanupDemo(prisma as never, () => {})).toEqual({ removed: 1, kept: 1 });
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["a"] } } });
    expect(updateMany).toHaveBeenCalledWith({ where: { id: { in: ["b"] } }, data: { isDemo: false } });
    expect(prisma.plan.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { isDemo: true } }));
  });
  it("demo code never touches users, wallets, transactions or servers", () => {
    expect(read("src/lib/demo-mode.ts")).not.toMatch(/prisma\.(user|server|walletTransaction|transaction)\b/);
  });
  it("rewrites DEMO_MODE in .env text", () => {
    expect(withEnvVar("A=1\nDEMO_MODE=true\nB=2\n", "DEMO_MODE", "false")).toBe("A=1\nDEMO_MODE=false\nB=2\n");
    expect(withEnvVar("A=1", "DEMO_MODE", "false")).toBe("A=1\nDEMO_MODE=false\n");
  });
});

describe("env template and startup", () => {
  it(".env.example matches the agreed template", () => {
    const t = read(".env.example");
    for (const l of ["POSTGRES_PASSWORD=change-this-db-password", "AUTH_SECRET=replace-with-random-32-char-secret", "AUTH_URL=https://servers.driftpvp.fun", "PUBLIC_IP=130.94.60.160", "ADMIN_EMAIL=admin@driftpvp.fun", "ADMIN_PASSWORD=your-strong-admin-password", "FALLBACK_ADMIN_PASSWORD=your-fallback-password", "DEMO_MODE=true", "CLOUDFLARE_API_TOKEN=", "STRIPE_SECRET_KEY=sk_test_your_copied_key_here", "STRIPE_WEBHOOK_SECRET=whsec_your_copied_secret_here", "SKIPCASH_API_URL=https://skipcashtest.azurewebsites.net", "SKIPCASH_WEBHOOK_SECRET="]) expect(t).toContain(l);
    expect(t.split("\n").filter((l) => /^[A-Z_]+=/.test(l))).toHaveLength(17);
  });
  it("compose loads the persistent .env and drops the removed integrations", () => {
    const c = read("docker-compose.yml");
    for (const k of ["CRAFTY_", "APPLE_", "GOOGLE_", "DISCORD_BOT_TOKEN", "SMTP_"]) expect(c).not.toContain(k);
    expect(c).toContain("path: /DATA/AppData/mc-hosting/.env");
    expect(c).toContain("required: false");
    expect(c).toContain("/DATA/AppData/mc-hosting:/DATA/AppData/mc-hosting");
  });
  it("the image bundles .env.example and the entrypoint creates, loads and defaults", () => {
    expect(read("Dockerfile")).toContain(".env.example /app/.env.example");
    const e = read("docker-entrypoint.sh");
    for (const d of ["cp /app/.env.example", "PROVISIONER_MODE:-docker", "AUTH_TRUST_HOST:-true", "DOMAIN_SUFFIX:-driftpvp.fun", "DOWNTIME_GRACE_HOURS:-6", "DOWNTIME_OUTAGE_MINUTES:-5", "TZ:-Asia/Qatar", "/DATA/AppData/driftpvp-servers", "/DATA/AppData/mc-hosting/backups", "/DATA/AppData/mc-hosting/uploads", "replace-with-random-32-char-secret", "mc-host-db:5432/mchost?schema=public"]) expect(e).toContain(d);
    expect(e).toContain("postgresql://mchost:${POSTGRES_PASSWORD");
  });
});
