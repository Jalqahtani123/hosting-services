import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    calls,
    sid: "sess1" as string | undefined,
    cookieNames: ["authjs.session-token", "__Secure-authjs.session-token", "__Secure-authjs.session-token.0", "authjs.csrf-token"],
    set: vi.fn(),
    updateMany: vi.fn(async () => {
      calls.push("revoke");
      return { count: 1 };
    }),
    signOut: vi.fn(async () => {
      calls.push("signOut");
    }),
    redirect: vi.fn((to: string) => {
      calls.push(`redirect:${to}`);
      throw new Error(`NEXT_REDIRECT:${to}`);
    }),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: { userSession: { updateMany: m.updateMany } } }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "u1", sid: m.sid } }), signIn: vi.fn(), signOut: m.signOut }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => m.cookieNames.map((name) => ({ name })), set: m.set }) }));
vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("next-auth", () => ({ AuthError: class AuthError extends Error {} }));
vi.mock("@/lib/mail", () => ({ sendMail: vi.fn() }));
vi.mock("@/lib/reset", () => ({ createResetLink: vi.fn(), hashToken: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/discord", () => ({ notifyDiscord: vi.fn(async () => undefined) }));
vi.mock("@/lib/referrals", () => ({ attachReferral: vi.fn(async () => undefined) }));
vi.mock("@/lib/session", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/account-deletion", () => ({ isReservedAccountEmail: () => false }));

import { logout } from "@/actions/auth";
import { sessionCookieClears, SESSION_COOKIE } from "@/lib/session-cookies";

beforeEach(() => {
  m.calls.length = 0;
  m.sid = "sess1";
  m.set.mockClear();
  m.updateMany.mockClear();
  m.signOut.mockClear();
  m.redirect.mockClear();
});

describe("sessionCookieClears", () => {
  it("expires every session cookie variant with the flags Auth.js sets, and nothing else", () => {
    const out = sessionCookieClears(["authjs.session-token", "__Secure-authjs.session-token", "__Secure-authjs.session-token.1", "authjs.csrf-token", "theme"]);
    expect(out.map((c) => c.name)).toEqual(["authjs.session-token", "__Secure-authjs.session-token", "__Secure-authjs.session-token.1"]);
    for (const c of out) {
      expect(c.value).toBe("");
      expect(c.options).toMatchObject({ path: "/", maxAge: 0, httpOnly: true, sameSite: "lax" });
    }
    expect(out.map((c) => c.options.secure)).toEqual([false, true, true]);
  });
  it("matches the legacy next-auth names and ignores duplicates", () => {
    expect(SESSION_COOKIE.test("next-auth.session-token")).toBe(true);
    expect(sessionCookieClears(["authjs.session-token", "authjs.session-token"])).toHaveLength(1);
  });
});

describe("logout action", () => {
  it("revokes the session, signs out, expires leftover cookies and lands on /login", async () => {
    await expect(logout()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(m.updateMany).toHaveBeenCalledWith({ where: { id: "sess1", revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(m.signOut).toHaveBeenCalledWith({ redirect: false });
    expect(m.set.mock.calls.map((c) => c[0])).toEqual(["authjs.session-token", "__Secure-authjs.session-token", "__Secure-authjs.session-token.0"]);
    expect(m.set.mock.calls[1][2]).toMatchObject({ path: "/", maxAge: 0, secure: true });
    expect(m.calls).toEqual(["revoke", "signOut", "redirect:/login"]);
  });

  it("still redirects to /login when the revoke or Auth.js sign-out throws (never stuck signed in)", async () => {
    m.updateMany.mockRejectedValueOnce(new Error("db down"));
    m.signOut.mockRejectedValueOnce(new Error("auth down"));
    await expect(logout()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(m.set).toHaveBeenCalled();
  });

  it("works for a session without a tracked row", async () => {
    m.sid = undefined;
    await expect(logout()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(m.updateMany).not.toHaveBeenCalled();
  });
});
