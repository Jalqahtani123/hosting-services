import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PLAN_CONFIG } from "@/lib/plan-config";

const h = vi.hoisted(() => ({
  server: null as Record<string, unknown> | null,
  txCalls: 0,
  serverUpdates: [] as Record<string, unknown>[],
  unsuspend: vi.fn(async () => undefined),
  audit: vi.fn(async () => undefined),
  uploads: [] as { dir: string; name: string; data: string }[],
  download: { name: "pack.zip", data: Buffer.alloc(0) as Buffer },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireUser: async () => ({ id: "u1", role: "CUSTOMER", walletBalance: 99999 }), requireAdmin: async () => ({ id: "a1", role: "ADMIN" }), requireStaff: vi.fn() }));
vi.mock("@/lib/access", () => ({ assertServerPerm: async () => ({ server: h.server }), getServerAccess: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: h.audit }));
vi.mock("@/lib/activity", () => ({ logActivity: vi.fn(async () => undefined) }));
vi.mock("@/lib/plan-config-server", () => ({ getPlanConfig: async () => DEFAULT_PLAN_CONFIG }));
vi.mock("@/lib/capacity", () => ({ getCapacity: async () => ({ global: { remainingRamGb: 50 }, nodes: [] }) }));
vi.mock("@/lib/wallet", () => ({ adjustWallet: vi.fn(), InsufficientFundsError: class extends Error {} }));
vi.mock("@/lib/servers", () => ({ unsuspendServer: h.unsuspend, suspendServer: vi.fn(), sendCommand: vi.fn(), allocatePorts: vi.fn(), loadServer: vi.fn(), powerServer: vi.fn(), provisionServer: vi.fn(), terminateServer: vi.fn(), validateSubdomain: vi.fn() }));
vi.mock("@/lib/files", () => ({
  fileStore: () => ({
    upload: async (dir: string, name: string, data: Buffer) => void h.uploads.push({ dir, name, data: data.toString("utf8") }),
    mkdir: async () => undefined,
  }),
}));
vi.mock("@/lib/url-import", () => ({ downloadFromUrl: async () => h.download }));
vi.mock("@/lib/sftp-server", () => ({ sftpEnabled: () => false, sftpPublicInfo: vi.fn() }));
vi.mock("@/lib/provisioner/pterodactyl", () => ({ ptero: vi.fn() }));
vi.mock("@/lib/updates", () => ({ checkUpdates: vi.fn(), applyAddonUpdate: vi.fn() }));
vi.mock("@/lib/preset-apply", () => ({ applyPresetToServer: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ requirePermission: vi.fn() }));
vi.mock("@/lib/staff-scope", () => ({ assertServerInScope: vi.fn() }));
vi.mock("@/lib/server-removal", () => ({ removeServerForDeletion: vi.fn() }));
vi.mock("@/lib/server-immutable", () => ({ assertServerUpdateAllowed: vi.fn() }));
vi.mock("@/lib/dns", () => ({ syncServerDns: vi.fn() }));
vi.mock("@/lib/lifecycle", () => ({ notifyWaitlist: vi.fn() }));
vi.mock("@/lib/prisma", () => {
  const server = {
    findUniqueOrThrow: async () => ({ ...h.server }),
    update: async ({ data }: { data: Record<string, unknown> }) => {
      h.serverUpdates.push(data);
      return {};
    },
  };
  return {
    prisma: {
      server,
      siteSettings: { findUniqueOrThrow: async () => ({ currency: "QAR", maxOrderAmount: null, maxWalletCap: null }) },
      $transaction: async () => {
        h.txCalls++;
        return undefined;
      },
    },
  };
});

import { adminUnsuspend } from "@/actions/admin/servers";
import { previewUpgrade, upgradeServer } from "@/actions/advanced";
import { importFromUrl } from "@/actions/files-extra";

beforeEach(() => {
  h.txCalls = 0;
  h.serverUpdates = [];
  h.uploads = [];
  h.unsuspend.mockClear();
  h.audit.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("adminUnsuspend and expired trials", () => {
  const day = 86_400_000;
  it("extends an expired trial by 7 days so the next tick does not suspend it again, and says so", async () => {
    h.server = { isTrial: true, trialEndsAt: new Date(Date.now() - day) };
    const before = Date.now();
    const r = await adminUnsuspend("s1");
    expect(r).toMatchObject({ ok: true });
    expect((r as { message: string }).message).toMatch(/extended by 7 days/);
    const ends = (h.serverUpdates[0].trialEndsAt as Date).getTime();
    expect(ends).toBeGreaterThanOrEqual(before + 7 * day);
    expect(ends).toBeLessThan(before + 7 * day + 60_000);
    expect(h.serverUpdates[0]).toMatchObject({ billingState: "ACTIVE" });
  });
  it("leaves a No Expiry trial (trialEndsAt null) alone with the plain message", async () => {
    h.server = { isTrial: true, trialEndsAt: null };
    const r = await adminUnsuspend("s1");
    expect(r).toMatchObject({ ok: true, message: "Server unsuspended" });
    expect(h.serverUpdates[0]).not.toHaveProperty("trialEndsAt");
  });
  it("writes the new trial end before lifting the suspension, so no tick can re-suspend in between", async () => {
    const order: string[] = [];
    h.server = { isTrial: true, trialEndsAt: new Date(Date.now() - day) };
    h.unsuspend.mockImplementationOnce(async () => void order.push(`unsuspend after ${h.serverUpdates.length} update(s)`));
    await adminUnsuspend("s1");
    expect(order).toEqual(["unsuspend after 1 update(s)"]);
    expect(h.serverUpdates[0]).toHaveProperty("trialEndsAt");
  });
  it("leaves a running trial and a paid server's dates alone", async () => {
    h.server = { isTrial: true, trialEndsAt: new Date(Date.now() + 3 * day) };
    expect((await adminUnsuspend("s1") as { message: string }).message).toBe("Server unsuspended");
    expect(h.serverUpdates[0]).not.toHaveProperty("trialEndsAt");
    h.serverUpdates = [];
    h.server = { isTrial: false, trialEndsAt: null };
    await adminUnsuspend("s1");
    expect(h.serverUpdates[0]).not.toHaveProperty("trialEndsAt");
  });
});

describe("L4 upgrade guard for trials", () => {
  const paid = { id: "s1", ownerId: "u1", name: "S", ramGb: 4, cpuCores: 2, vcpuCount: 2, maxPlayers: 40, planId: null, monthlyPrice: 4000, expiresAt: new Date(Date.now() + 15 * 86_400_000), billingState: "ACTIVE", isExternal: false, isTrial: false, countsTowardPool: true, nodeId: null };
  it("a trial cannot be upgraded: preview explains why and upgradeServer never opens a transaction", async () => {
    h.server = { ...paid, isTrial: true };
    const preview = await previewUpgrade("s1", 8);
    expect(preview).toMatchObject({ ok: true, data: { reason: expect.stringMatching(/Keep Server & Renew/) } });
    expect(await upgradeServer("s1", 8)).toMatchObject({ ok: false, error: expect.stringMatching(/Free trial/) });
    expect(h.txCalls).toBe(0);
  });
  it("the same server as a paid one has no blocking reason and reaches the charge transaction", async () => {
    h.server = paid;
    expect(await previewUpgrade("s1", 8)).toMatchObject({ ok: true, data: { reason: null } });
    await upgradeServer("s1", 8);
    expect(h.txCalls).toBe(1);
  });
});

describe("importFromUrl with extract", () => {
  const server = { id: "s1", software: "PAPER", provisioner: "DOCKER", port: 25601, maxPlayers: 20 };
  beforeEach(() => {
    h.server = server;
  });
  function zip(name: string, text: string): Buffer {
    const data = Buffer.from(text);
    const nm = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nm.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nm.length, 28);
    const l = Buffer.concat([local, nm, data]);
    const cdp = Buffer.concat([cd, nm]);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cdp.length, 12);
    eocd.writeUInt32LE(l.length, 16);
    return Buffer.concat([l, cdp, eocd]);
  }
  it("extracts through the server.properties guard (port locked, player cap enforced)", async () => {
    h.download = { name: "pack.zip", data: zip("server.properties", "server-port=1\nmax-players=900\nmotd=x\n") };
    expect(await importFromUrl("s1", "https://x/pack.zip", "/", true)).toMatchObject({ ok: true });
    expect(h.uploads).toHaveLength(1);
    expect(h.uploads[0].data).toContain("server-port=25565");
    expect(h.uploads[0].data).toContain("max-players=20");
    expect(h.uploads[0].data).toContain("motd=x");
  });
  it("turns a corrupt archive into a friendly failure", async () => {
    h.download = { name: "pack.zip", data: Buffer.from("not a zip at all, definitely not") };
    expect(await importFromUrl("s1", "https://x/pack.zip", "/", true)).toMatchObject({ ok: false, error: expect.stringMatching(/zip/i) });
    expect(h.uploads).toHaveLength(0);
  });
  it("guards a plain server.properties download too, and stores other files untouched", async () => {
    h.download = { name: "server.properties", data: Buffer.from("server-port=1\nmax-players=900\n") };
    await importFromUrl("s1", "https://x/server.properties", "/", false);
    expect(h.uploads[0].data).toContain("max-players=20");
    h.uploads = [];
    h.download = { name: "a.txt", data: Buffer.from("max-players=900") };
    await importFromUrl("s1", "https://x/a.txt", "/", false);
    expect(h.uploads[0].data).toBe("max-players=900");
  });
});
