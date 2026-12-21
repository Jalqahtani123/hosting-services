import { beforeEach, describe, expect, it, vi } from "vitest";
import zlib from "node:zlib";

const h = vi.hoisted(() => ({
  server: null as Record<string, unknown> | null,
  updates: [] as Record<string, unknown>[],
  debits: 0,
  files: [] as { name: string; size: number; isDir: boolean }[],
  readBinary: vi.fn(),
  guardResult: null as unknown,
  extract: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/activity", () => ({ logActivity: vi.fn(async () => undefined) }));
vi.mock("@/lib/session", () => ({ requireUser: async () => ({ id: "u1", role: "CUSTOMER" }), getSessionUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/access", () => ({ assertServerPerm: async () => ({ server: h.server }), powerPermission: () => "power" }));
vi.mock("@/lib/wallet", () => ({
  InsufficientFundsError: class extends Error {},
  adjustWallet: vi.fn(async () => {
    h.debits++;
    return { id: "wt1" };
  }),
}));
vi.mock("@/lib/files", () => ({ fileStore: () => ({ list: async () => h.files, readBinary: h.readBinary }), normalizeRel: (p: string) => p }));
vi.mock("@/lib/prisma", () => {
  const tx = {
    server: {
      findFirst: async () => h.server,
      findUnique: async () => h.server,
      update: async ({ data }: { data: Record<string, unknown> }) => {
        h.updates.push(data);
        return {};
      },
    },
    walletTransaction: { update: async () => ({}) },
  };
  return { prisma: { ...tx, $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx) } };
});
vi.mock("@/lib/capacity", () => ({ getCapacity: vi.fn() }));
vi.mock("@/lib/servers", () => ({ powerServer: vi.fn(), allocatePorts: vi.fn(), loadServer: vi.fn(), provisionServer: vi.fn(), provisioningReady: vi.fn(), suspendServer: vi.fn(), terminateServer: vi.fn() }));
vi.mock("@/lib/plan-config-server", () => ({ getPlanConfig: vi.fn() }));
vi.mock("@/lib/modrinth", () => ({ installModrinth: vi.fn() }));
vi.mock("@/lib/port-scan", () => ({ liveUsedPorts: vi.fn() }));
vi.mock("@/lib/discord-roles", () => ({ syncDiscordRole: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notifyUser: vi.fn(async () => undefined) }));
vi.mock("@/lib/discord", () => ({ notifyDiscord: vi.fn() }));
vi.mock("@/lib/mail", () => ({ sendMail: vi.fn() }));
vi.mock("@/lib/backups", () => ({ createBackup: vi.fn(), deleteBackup: vi.fn(), restoreBackup: vi.fn() }));
vi.mock("@/lib/zip-extract", async (orig) => ({ ...(await orig<typeof import("@/lib/zip-extract")>()), extractZipToStore: h.extract }));
vi.mock("../src/app/api/servers/[id]/guard", () => ({ guard: async () => h.guardResult, errorJson: (e: unknown) => Response.json({ error: String(e) }, { status: 500 }) }));

import { renewServer } from "@/actions/server";
import { renewFromWallet } from "@/lib/lifecycle";
import { convertTrialServer } from "@/lib/trial-service";
import { TRIAL_EXPIRED_REASON } from "@/lib/trial";
import { readZip, planMrpack } from "@/lib/mrpack";
import { rateLimitSize, resetRateLimits } from "@/lib/rate-limit";
import { containsCardNumber, validateManualReference } from "@/lib/topup-audit";
import { creditPaidUncredited, TopupError } from "@/lib/topup-credit";
import { GET as packGet } from "@/app/api/packs/[id]/[name]/route";
import { POST as extractPost } from "@/app/api/servers/[id]/files/extract/route";

beforeEach(() => {
  h.updates = [];
  h.debits = 0;
  h.files = [];
  h.guardResult = null;
  h.readBinary.mockReset();
  h.server = { id: "s1", ownerId: "u1", name: "S", isTrial: true, isExternal: false, monthlyPrice: 3000, status: "STOPPED", billingState: "ACTIVE", suspendedReason: null, ramGb: 2 };
});

/** Minimal single-entry zip builder. */
function zip(name: string, data: Buffer, opts: { method?: 0 | 8; compSize?: number; declaredSize?: number } = {}): Buffer {
  const method = opts.method ?? 0;
  const body = method === 8 ? zlib.deflateRawSync(data) : data;
  const nm = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(method, 8);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nm.length, 26);
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(method, 10);
  cd.writeUInt32LE(opts.compSize ?? body.length, 20);
  cd.writeUInt32LE(opts.declaredSize ?? data.length, 24);
  cd.writeUInt16LE(nm.length, 28);
  const localPart = Buffer.concat([local, nm, body]);
  const cdPart = Buffer.concat([cd, nm]);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdPart.length, 12);
  eocd.writeUInt32LE(localPart.length, 16);
  return Buffer.concat([localPart, cdPart, eocd]);
}

describe("H1 trial servers cannot be renewed for 30 days", () => {
  it("renewServer rejects a trial before any debit", async () => {
    const r = await renewServer("s1");
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).toMatch(/Keep Server & Renew/);
    expect(h.debits).toBe(0);
  });
  it("renewFromWallet refuses a trial too", async () => {
    await expect(renewFromWallet(h.server as never, "u1")).rejects.toThrow(/Keep Server & Renew/);
    expect(h.debits).toBe(0);
  });
  it("a paid server still renews", async () => {
    h.server = { ...h.server, isTrial: false };
    const r = await renewServer("s1");
    expect(r.ok).toBe(true);
    expect(h.debits).toBe(1);
  });
});

describe("H2 convertTrialServer", () => {
  it("unsuspends only a trial-expiry suspension", async () => {
    h.server = { ...h.server, status: "SUSPENDED", suspendedReason: TRIAL_EXPIRED_REASON };
    const r = await convertTrialServer("u1", "s1");
    expect(r.ok).toBe(true);
    expect(h.updates[0]).toMatchObject({ isTrial: false, status: "STOPPED", suspendedReason: null });
  });
  it("refuses an admin-suspended trial without debiting", async () => {
    h.server = { ...h.server, status: "SUSPENDED", suspendedReason: "Abuse reported" };
    const r = await convertTrialServer("u1", "s1");
    expect(r.ok).toBe(false);
    expect(h.debits).toBe(0);
    expect(h.updates).toHaveLength(0);
  });
  it.each([{ status: "TERMINATED" }, { status: "ARCHIVED" }, { billingState: "DELETED" }])("refuses %o without debiting", async (patch) => {
    h.server = { ...h.server, ...patch };
    const r = await convertTrialServer("u1", "s1");
    expect(r.ok).toBe(false);
    expect(h.debits).toBe(0);
  });
});

describe("M3/L2 zip safety", () => {
  it("readZip turns a truncated archive into a friendly error", () => {
    const z = zip("modrinth.index.json", Buffer.from("{}"));
    const cut = Buffer.concat([z.subarray(0, 40), z.subarray(z.length - 22)]);
    expect(() => planMrpack(cut)).toThrow(/valid|readable/);
    expect(() => readZip(cut)).toThrow(/valid|readable/);
    expect(() => readZip(cut)).not.toThrow(RangeError);
  });
  it("readZip rejects an entry declaring more than the cap", () => {
    expect(() => readZip(zip("a.bin", Buffer.from("x"), { declaredSize: 300 * 1024 * 1024 }))).toThrow(/too large/);
  });
  it("readZip rejects a stored entry whose sizes disagree", () => {
    const [e] = readZip(zip("a.txt", Buffer.from("hello"), { declaredSize: 9 }));
    expect(() => e.data()).toThrow(/valid|readable/);
  });
  it("readZip reads a normal deflated entry", () => {
    const [e] = readZip(zip("a.txt", Buffer.from("hello hello hello"), { method: 8 }));
    expect(e.data().toString()).toBe("hello hello hello");
  });
  it("stored entries with compSize != size are refused by the extractor", async () => {
    const real = await vi.importActual<typeof import("@/lib/zip-extract")>("@/lib/zip-extract");
    const store = { upload: vi.fn(), mkdir: vi.fn() };
    await expect(real.extractZipToStore(store, "/", zip("a.txt", Buffer.from("hello"), { compSize: 3 }))).rejects.toThrow(/corrupted/);
    expect(store.upload).not.toHaveBeenCalled();
    await expect(real.extractZipToStore(store, "/", zip("a.txt", Buffer.from("hello")))).resolves.toBe(1);
  });
});

describe("12-digit runs and mixed scripts are not card numbers", () => {
  it.each(["receipt 123456789012", "٤١١١ ١١١١ ١١١١", "ref 4111 abc 1111 1111 1111"])("allows %s", (r) => expect(containsCardNumber(r)).toBe(false));
});

describe("M2 manual reference never holds a card number", () => {
  it.each(["CASH-2026-0007", "receipt 12 34 56", "bank ref 123456789012"])("allows %s", (r) => expect(validateManualReference(r)).toBe(r));
  it.each(["4111111111111111", "card 4111 1111 1111 1111", "4111-1111-1111-1111 ok", "ref 1234567890123", "ref 79927398713 1234", "4111.1111.1111.1111", "4111/1111/1111/1111", "4111_1111_1111_1111", "4111 - 1111 / 1111 . 1111", "４１１１１１１１１１１１１１１１", "٤١١١ ١١١١ ١١١١ ١١١١", "۴۱۱۱-۱۱۱۱-۱۱۱۱-۱۱۱۱", "٤١١١١١١١١١١١١١١١١"])("rejects %s", (r) => expect(validateManualReference(r)).toBeNull());
});

describe("M1 creditPaidUncredited", () => {
  const mk = (p: Record<string, unknown>) => {
    const row = { id: "p1", userId: "u1", amount: 5000, currency: "QAR", provider: "STRIPE", providerRef: "cs_1", status: "FAILED", creditStatus: "PAID_UNCREDITED", paidAt: null, reportedAmount: null, walletTxId: null, ...p };
    return {
      payment: { findUnique: async () => row, updateMany: vi.fn(async () => ({ count: 1 })), update: async () => ({}) },
      user: { findUniqueOrThrow: async () => ({ id: "u1", walletBalance: 0, maxOrderAmount: null, maxWalletCap: null }) },
      siteSettings: { findUnique: async () => ({ currency: "QAR", maxOrderAmount: null, maxWalletCap: null }) },
      walletTransaction: { update: async () => ({}) },
    };
  };
  const credit = (tx: ReturnType<typeof mk>) => creditPaidUncredited(tx as never, { paymentId: "p1", adminId: "a", note: "n" });
  const walletCalls = async () => {
    const { adjustWallet } = await import("@/lib/wallet");
    return vi.mocked(adjustWallet);
  };
  beforeEach(async () => (await walletCalls()).mockClear());

  it("refuses non-QAR payments", async () => {
    await expect(credit(mk({ currency: "USD" }))).rejects.toThrow(TopupError);
  });
  it("refuses a stored-QAR row the gateway reported in another currency (no reported amount stored)", async () => {
    await expect(credit(mk({ reportedAmount: null }))).rejects.toThrow(/Manual Top-Up log/);
    expect(await walletCalls()).not.toHaveBeenCalled();
  });
  it("refuses an amount-mismatch row without a reported amount instead of crediting the stored amount", async () => {
    const tx = mk({ reportedAmount: null });
    await expect(credit(tx)).rejects.toThrow(TopupError);
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });
  it("credits the reported amount when it is lower than the stored one", async () => {
    const r = await credit(mk({ reportedAmount: 2000 }));
    expect(r.amount).toBe(2000);
    expect((await walletCalls()).mock.calls[0][1]).toMatchObject({ amount: 2000 });
  });
  it("refuses a row that already has a wallet transaction (legacy backfilled PAID row) and credits nothing", async () => {
    const tx = mk({ status: "PAID", walletTxId: "wt_old" });
    await expect(credit(tx)).rejects.toThrow(/not awaiting a wallet credit/);
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    expect(await walletCalls()).not.toHaveBeenCalled();
  });
  it("the claim itself requires walletTxId null", async () => {
    const tx = mk({ status: "PAID" });
    await credit(tx);
    expect(tx.payment.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ creditStatus: "PAID_UNCREDITED", walletTxId: null }) }));
  });
  it("rejects a note holding a card number before touching anything", async () => {
    const tx = mk({ reportedAmount: 5000 });
    await expect(creditPaidUncredited(tx as never, { paymentId: "p1", adminId: "a", note: "paid with 4111-1111-1111-1111" })).rejects.toThrow(/card number or long digit sequence/);
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });
  it("still credits when the settings row is missing (no global cap)", async () => {
    const tx = mk({ reportedAmount: 5000 });
    tx.siteSettings.findUnique = async () => null as never;
    expect((await credit(tx)).amount).toBe(5000);
  });
  it("credits min(stored, reported) when reported is higher", async () => {
    expect((await credit(mk({ reportedAmount: 9000 }))).amount).toBe(5000);
  });
  it("credits the full stored amount for a paid-but-uncredited row (credit step was denied, gateway amount matched)", async () => {
    expect((await credit(mk({ status: "PAID" }))).amount).toBe(5000);
  });
});

describe("M4 /api/packs", () => {
  const call = (name: string) => packGet(new Request("http://x"), { params: Promise.resolve({ id: "s1", name }) });
  beforeEach(() => {
    h.server = { id: "s1", status: "STOPPED", billingState: "ACTIVE" };
    h.files = [{ name: "p.zip", size: 10, isDir: false }];
    h.readBinary.mockResolvedValue(Buffer.from("0123456789"));
    resetRateLimits();
  });
  it("does not count requests for servers that do not exist (junk ids cannot fill the limiter)", async () => {
    h.server = null;
    for (let i = 0; i < 150; i++) expect((await packGet(new Request("http://x"), { params: Promise.resolve({ id: `junk${i}`, name: "p.zip" }) })).status).toBe(404);
    expect(rateLimitSize()).toBe(0);
  });
  it("ignores a spoofable X-Forwarded-For for the per-visitor limit, keeping only the per-server cap", async () => {
    const spoof = (i: number) => packGet(new Request("http://x", { headers: { "x-forwarded-for": `9.9.9.${i}` } }), { params: Promise.resolve({ id: "s1", name: "p.zip" }) });
    for (let i = 0; i < 120; i++) expect((await spoof(i % 250)).status).toBe(200);
    expect((await spoof(1)).status).toBe(429);
  });
  it("one visitor's rejected requests do not burn the shared per-server budget", async () => {
    const from = (ip: string) => packGet(new Request("http://x", { headers: { "cf-connecting-ip": ip } }), { params: Promise.resolve({ id: "s1", name: "p.zip" }) });
    for (let i = 0; i < 25; i++) await from("1.1.1.1");
    expect((await from("2.2.2.2")).status).toBe(200);
    // 20 passed the IP check and counted; the 5 rejected ones did not touch the server counter
    for (let i = 0; i < 99; i++) expect((await from(`3.3.3.${i}`)).status).toBe(200);
    expect((await from("4.4.4.4")).status).toBe(429);
  });
  it("429s one visitor after 20 downloads a minute, but not another visitor (Cloudflare IP header)", async () => {
    const from = (ip: string) => packGet(new Request("http://x", { headers: { "cf-connecting-ip": ip } }), { params: Promise.resolve({ id: "s1", name: "p.zip" }) });
    for (let i = 0; i < 20; i++) expect((await from("1.1.1.1")).status).toBe(200);
    const blocked = await from("1.1.1.1");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBe("60");
    expect((await from("2.2.2.2")).status).toBe(200);
  });
  it("404s on malformed percent-encoding", async () => expect((await call("%E0%A4%A")).status).toBe(404));
  it.each([{ status: "SUSPENDED" }, { status: "TERMINATED" }, { status: "ARCHIVED" }, { billingState: "GRACE_PERIOD" }])("404s for %o", async (patch) => {
    h.server = { ...h.server, ...patch };
    expect((await call("p.zip")).status).toBe(404);
  });
  it("404s for an oversized pack without reading it", async () => {
    h.files = [{ name: "p.zip", size: 251 * 1024 * 1024, isDir: false }];
    expect((await call("p.zip")).status).toBe(404);
    expect(h.readBinary).not.toHaveBeenCalled();
  });
  it("serves with a short public cache", async () => {
    const res = await call("p.zip");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=60");
  });
});

describe("L5 extract route", () => {
  const post = async (body: unknown) => (await extractPost(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "s1" }) }))!;
  it("returns the guard's 403 without touching files", async () => {
    h.guardResult = { error: Response.json({ error: "Forbidden" }, { status: 403 }) };
    expect((await post({ path: "/a.zip" })).status).toBe(403);
    expect(h.readBinary).not.toHaveBeenCalled();
  });
  it("400s for a non-zip path", async () => {
    h.guardResult = { user: { id: "u1" }, server: h.server };
    expect((await post({ path: "/a.txt" })).status).toBe(400);
  });
  it("extracts for a permitted user", async () => {
    h.guardResult = { user: { id: "u1" }, server: h.server };
    h.files = [{ name: "a.zip", size: 3, isDir: false }];
    h.readBinary.mockResolvedValue(Buffer.from("zip"));
    h.extract.mockResolvedValue(3);
    const res = await post({ path: "/pack/a.zip" });
    expect(await res.json()).toEqual({ ok: true, count: 3 });
  });
  it("413s a zip over 1 GB from the listing, before reading it", async () => {
    h.guardResult = { user: { id: "u1" }, server: h.server };
    h.files = [{ name: "a.zip", size: 1024 * 1024 * 1024 + 1, isDir: false }];
    expect((await post({ path: "/a.zip" })).status).toBe(413);
    expect(h.readBinary).not.toHaveBeenCalled();
  });
  it("404s when the zip is not in the listing", async () => {
    h.guardResult = { user: { id: "u1" }, server: h.server };
    expect((await post({ path: "/missing.zip" })).status).toBe(404);
    expect(h.readBinary).not.toHaveBeenCalled();
  });
});
