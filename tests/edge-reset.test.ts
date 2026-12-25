import { beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

const m = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mock surface, typed loosely on purpose
  const prisma: Record<string, any> = {
    user: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn(async () => ({})) },
    passwordResetToken: { findUnique: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })) },
  };
  prisma.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return {
    prisma,
    sendMail: vi.fn(async () => ({ delivered: true }) as { delivered: boolean; error?: string }),
    createResetLink: vi.fn(async () => "https://panel.example.test/reset-password?token=t"),
    audit: vi.fn(async () => undefined),
    requireAdmin: vi.fn(async () => ({ id: "admin1", role: "ADMIN" })),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/mail", () => ({ sendMail: m.sendMail }));
vi.mock("@/lib/reset", () => ({
  createResetLink: m.createResetLink,
  hashToken: (t: string) => crypto.createHash("sha256").update(t).digest("hex"),
}));
vi.mock("@/lib/audit", () => ({ audit: m.audit }));
vi.mock("@/lib/discord", () => ({ notifyDiscord: vi.fn(async () => undefined) }));
vi.mock("@/lib/referrals", () => ({ attachReferral: vi.fn(async () => undefined) }));
vi.mock("@/lib/session", () => ({ requireUser: vi.fn(), requireAdmin: m.requireAdmin, isStaff: () => false }));
vi.mock("@/auth", () => ({ signIn: vi.fn(), signOut: vi.fn() }));
vi.mock("next-auth", () => ({ AuthError: class AuthError extends Error {} }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/account-deletion", () => ({ isReservedAccountEmail: () => false, DELETED_ACCOUNT_EMAIL: "x", TOMBSTONE_LOCK: "y", assertCanDeleteUser: vi.fn(), buildDeletionEmail: vi.fn(), deletionNoticeText: vi.fn(), normalizeDeletionReason: vi.fn(), summarizeChannels: vi.fn() }));
vi.mock("@/lib/rbac", () => ({}));
vi.mock("@/lib/discord-dm", () => ({ sendDiscordDm: vi.fn(), discordDmConfigured: () => false }));

import { requestPasswordReset, resetPassword } from "@/actions/auth";
import { resetRateLimits } from "@/lib/rate-limit";
import { adminResetPassword } from "@/actions/admin/users";

const GENERIC = /If an account exists for that email, a reset link is on its way/;
const MAIL_RETRY = /couldn't send the email right now/;

function form(fields: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

const activeUser = { id: "u1", name: "Sam", email: "sam@example.test", status: "ACTIVE", role: "CUSTOMER" };

beforeEach(() => {
  resetRateLimits();
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  m.prisma.user.findUnique.mockResolvedValue(null);
  m.sendMail.mockResolvedValue({ delivered: true });
  m.prisma.passwordResetToken.updateMany.mockResolvedValue({ count: 1 });
  m.prisma.passwordResetToken.findUnique.mockResolvedValue(null);
});

describe("requestPasswordReset", () => {
  it("rejects a malformed email without touching the database", async () => {
    const r = await requestPasswordReset(null, form({ email: "not-an-email" }));
    expect(r).toEqual({ ok: false, error: "Enter a valid email address." });
    expect(m.prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("answers an unknown email with the same generic success and sends nothing", async () => {
    const r = await requestPasswordReset(null, form({ email: "ghost@example.test" }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.message).toMatch(GENERIC);
    expect(m.createResetLink).not.toHaveBeenCalled();
    expect(m.sendMail).not.toHaveBeenCalled();
  });

  it("answers a suspended account with the same generic success, no link", async () => {
    m.prisma.user.findUnique.mockResolvedValueOnce({ ...activeUser, status: "SUSPENDED" });
    const r = await requestPasswordReset(null, form({ email: activeUser.email }));
    expect(r.ok).toBe(true);
    expect(m.createResetLink).not.toHaveBeenCalled();
  });

  it("emails a link for an active account and returns the generic success", async () => {
    m.prisma.user.findUnique.mockResolvedValueOnce(activeUser);
    const r = await requestPasswordReset(null, form({ email: "  SAM@example.test " }));
    expect(r.ok).toBe(true);
    expect(m.createResetLink).toHaveBeenCalledWith("u1");
    expect(m.sendMail).toHaveBeenCalledWith("sam@example.test", "Reset your password", expect.stringContaining("reset-password?token="));
  });

  it("with SMTP not configured (no error) still answers the generic success", async () => {
    m.prisma.user.findUnique.mockResolvedValueOnce(activeUser);
    m.sendMail.mockResolvedValueOnce({ delivered: false });
    const r = await requestPasswordReset(null, form({ email: activeUser.email }));
    expect(r.ok).toBe(true);
  });

  it("with an SMTP failure for an active account returns a clean fail, not a throw", async () => {
    m.prisma.user.findUnique.mockResolvedValueOnce(activeUser);
    m.sendMail.mockResolvedValueOnce({ delivered: false, error: "EAUTH" });
    const r = await requestPasswordReset(null, form({ email: activeUser.email }));
    expect(r).toEqual({ ok: false, error: expect.stringMatching(MAIL_RETRY) });
  });

  it("returns a clean fail when the database lookup throws", async () => {
    m.prisma.user.findUnique.mockRejectedValueOnce(new Error("connection terminated"));
    const r = await requestPasswordReset(null, form({ email: activeUser.email }));
    expect(r.ok).toBe(false);
  });

  it("returns a clean fail when creating the reset token throws", async () => {
    m.prisma.user.findUnique.mockResolvedValueOnce(activeUser);
    m.createResetLink.mockRejectedValueOnce(new Error("db down"));
    const r = await requestPasswordReset(null, form({ email: activeUser.email }));
    expect(r.ok).toBe(false);
  });
});

describe("resetPassword", () => {
  const good = { token: "tok", password: "longenough1", confirm: "longenough1" };

  it("rejects short and mismatched passwords before any lookup", async () => {
    expect((await resetPassword(null, form({ ...good, password: "short", confirm: "short" }))).ok).toBe(false);
    expect((await resetPassword(null, form({ ...good, confirm: "different1" }))).ok).toBe(false);
    expect(m.prisma.passwordResetToken.findUnique).not.toHaveBeenCalled();
  });

  it("rejects unknown, used and expired tokens with the same message", async () => {
    const msg = "This reset link is invalid or has expired.";
    expect(await resetPassword(null, form(good))).toEqual({ ok: false, error: msg });
    m.prisma.passwordResetToken.findUnique.mockResolvedValueOnce({ id: "t1", userId: "u1", usedAt: new Date(), expiresAt: new Date(Date.now() + 1e6) });
    expect(await resetPassword(null, form(good))).toEqual({ ok: false, error: msg });
    m.prisma.passwordResetToken.findUnique.mockResolvedValueOnce({ id: "t1", userId: "u1", usedAt: null, expiresAt: new Date(Date.now() - 1) });
    expect(await resetPassword(null, form(good))).toEqual({ ok: false, error: msg });
  });

  it("resets once with an atomic single-use claim", async () => {
    m.prisma.passwordResetToken.findUnique.mockResolvedValueOnce({ id: "t1", userId: "u1", usedAt: null, expiresAt: new Date(Date.now() + 1e6) });
    const r = await resetPassword(null, form(good));
    expect(r.ok).toBe(true);
    expect(m.prisma.passwordResetToken.updateMany).toHaveBeenCalledWith({ where: { id: "t1", usedAt: null }, data: { usedAt: expect.any(Date) } });
    expect(m.prisma.user.update).toHaveBeenCalledTimes(1);
  });

  it("a concurrent second use of the same link loses the claim and changes nothing", async () => {
    m.prisma.passwordResetToken.findUnique.mockResolvedValueOnce({ id: "t1", userId: "u1", usedAt: null, expiresAt: new Date(Date.now() + 1e6) });
    m.prisma.passwordResetToken.updateMany.mockResolvedValueOnce({ count: 0 });
    const r = await resetPassword(null, form(good));
    expect(r).toEqual({ ok: false, error: "This reset link is invalid or has expired." });
    expect(m.prisma.user.update).not.toHaveBeenCalled();
  });

  it("returns a clean fail when the database throws mid-reset", async () => {
    m.prisma.passwordResetToken.findUnique.mockRejectedValueOnce(new Error("timeout"));
    const r = await resetPassword(null, form(good));
    expect(r.ok).toBe(false);
  });
});

describe("adminResetPassword", () => {
  it("emails the link and still returns it when delivery fails", async () => {
    m.prisma.user.findUniqueOrThrow.mockResolvedValueOnce(activeUser);
    m.sendMail.mockResolvedValueOnce({ delivered: false, error: "ECONNREFUSED" });
    const r = await adminResetPassword("u1", "link");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data?.link).toContain("reset-password");
      expect(r.message).toMatch(/Email delivery failed/);
    }
  });

  it("returns a clean fail (never throws) when the link cannot be created", async () => {
    m.prisma.user.findUniqueOrThrow.mockResolvedValueOnce(activeUser);
    m.createResetLink.mockRejectedValueOnce(new Error("db down"));
    const r = await adminResetPassword("u1", "link");
    expect(r.ok).toBe(false);
  });

  it("refuses to reset another admin's password", async () => {
    m.prisma.user.findUniqueOrThrow.mockResolvedValueOnce({ ...activeUser, id: "owner", role: "ADMIN" });
    const r = await adminResetPassword("owner", "link");
    expect(r.ok).toBe(false);
    expect(m.createResetLink).not.toHaveBeenCalled();
  });

  it("rejects a set-password value under 8 characters without writing", async () => {
    m.prisma.user.findUniqueOrThrow.mockResolvedValueOnce(activeUser);
    const r = await adminResetPassword("u1", "set", "short");
    expect(r).toEqual({ ok: false, error: "Password must be at least 8 characters" });
    expect(m.prisma.user.update).not.toHaveBeenCalled();
  });
});
