import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ lang: "en", update: vi.fn() }));

vi.mock("next/headers", () => ({ cookies: async () => ({ get: (n: string) => (n === "lang" && m.lang === "ar" ? { value: "ar" } : undefined) }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("qrcode", () => ({ default: {} }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "u1", mfaPending: true } }), signOut: vi.fn(), unstable_update: m.update }));
vi.mock("@/lib/prisma", () => ({ prisma: { auditLog: { create: vi.fn(async () => ({})) } } }));
vi.mock("@/lib/session", () => ({ requireAdmin: vi.fn(), requireUser: vi.fn() }));
vi.mock("@/lib/settings", () => ({ getSettings: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ ForbiddenError: class extends Error {}, rootAdminId: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/totp", () => ({ checkSecondFactor: vi.fn(), decryptSecret: vi.fn(), encryptSecret: vi.fn() }));
vi.mock("@/lib/totp-core", () => ({ generateBackupCodes: vi.fn(), generateSecret: vi.fn(), hashBackupCode: vi.fn(), otpauthUrl: vi.fn(), verifyTotp: vi.fn() }));

import { verifySecondFactor } from "@/actions/security";
import { translate } from "@/lib/i18n-dict";

const form = (code: string) => {
  const d = new FormData();
  d.set("code", code);
  return d;
};

beforeEach(() => {
  m.lang = "en";
  m.update.mockResolvedValue({ user: { mfaPending: true } });
});

describe("verifySecondFactor messages", () => {
  it("English is unchanged", async () => {
    expect(await verifySecondFactor(null, form(""))).toEqual({ ok: false, error: "Enter the 6-digit code from your authenticator app" });
    expect(await verifySecondFactor(null, form("000000"))).toEqual({
      ok: false,
      error: "That code didn't work. Check your phone's clock, or use a backup code. After 5 wrong codes you must wait 10 minutes.",
    });
  });
  it("Arabic follows the cookie", async () => {
    m.lang = "ar";
    expect(await verifySecondFactor(null, form(""))).toEqual({ ok: false, error: translate("ar", "err.2faCode") });
    expect(await verifySecondFactor(null, form("000000"))).toEqual({ ok: false, error: translate("ar", "err.auth.codeWrong") });
  });
});
