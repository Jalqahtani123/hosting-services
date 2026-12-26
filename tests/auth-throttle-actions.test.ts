import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

// The real src/auth.ts runs here (only NextAuth itself is faked), so the server actions and the credentials callback share the real authorize() throttle.
const m = vi.hoisted(() => {
  class AuthError extends Error {
    code?: string;
  }
  class CredentialsSignin extends AuthError {}
  return {
    AuthError,
    CredentialsSignin,
    lang: "en",
    ip: "203.0.113.7" as string | null,
    xff: null as string | null,
    authorize: null as null | ((raw: Record<string, unknown>, req: Request) => Promise<unknown>),
    findUnique: vi.fn(),
    sendMail: vi.fn(async () => ({ delivered: true })),
    tokenFind: vi.fn(),
    redirect: vi.fn(),
    headers: () => {
      const h = new Headers();
      if (m.ip) h.set("cf-connecting-ip", m.ip);
      if (m.xff) h.set("x-forwarded-for", m.xff);
      return h;
    },
    user: { update: vi.fn(async () => ({})) },
  };
});

vi.mock("next-auth", () => ({
  AuthError: m.AuthError,
  CredentialsSignin: m.CredentialsSignin,
  default: () => ({
    handlers: {},
    auth: vi.fn(),
    signOut: vi.fn(),
    unstable_update: vi.fn(),
    // Mimics Auth.js: run authorize(); null -> CredentialsSignin, thrown errors propagate.
    signIn: async (_p: string, opts: { email: string; password: string }) => {
      const req = new Request("http://t/api/auth/callback/credentials", { headers: m.headers() });
      const u = await m.authorize!({ email: opts.email, password: opts.password }, req);
      if (!u) throw new m.CredentialsSignin();
    },
  }),
}));
vi.mock("next-auth/providers/credentials", () => ({
  default: (o: { authorize: typeof m.authorize }) => {
    m.authorize = o.authorize;
    return o;
  },
}));
vi.mock("@auth/prisma-adapter", () => ({ PrismaAdapter: () => ({}) }));
vi.mock("@/auth.config", () => ({ default: { providers: [], callbacks: {} } }));
vi.mock("@/lib/discord-roles", () => ({ syncDiscordRole: vi.fn() }));
vi.mock("@/lib/oauth-link-policy", () => ({ shouldBlockOAuthLink: vi.fn() }));
vi.mock("@/lib/totp", () => ({ checkSecondFactor: vi.fn() }));
vi.mock("@/lib/user-sessions", () => ({ createUserSession: vi.fn(), secondFactorAllowed: vi.fn(), secondFactorFailed: vi.fn(), secondFactorReset: vi.fn(), touchUserSession: vi.fn() }));
vi.mock("@/lib/prisma", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose mock surface
  const prisma: Record<string, any> = {
    user: { findUnique: m.findUnique, create: vi.fn(), update: m.user.update },
    passwordResetToken: { findUnique: m.tokenFind, updateMany: vi.fn(async () => ({ count: 1 })) },
  };
  prisma.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "lang" && m.lang === "ar" ? { value: "ar" } : undefined) }),
  headers: async () => m.headers(),
}));
vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/mail", () => ({ sendMail: m.sendMail }));
vi.mock("@/lib/reset", () => ({ createResetLink: vi.fn(async () => "link"), hashToken: (t: string) => t }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/discord", () => ({ notifyDiscord: vi.fn() }));
vi.mock("@/lib/referrals", () => ({ attachReferral: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/account-deletion", () => ({ isReservedAccountEmail: () => false }));

import { loginWithCredentials, register, requestPasswordReset, resetPassword } from "@/actions/auth";
import "@/auth";
import { resetRateLimits } from "@/lib/rate-limit";
import { translate } from "@/lib/i18n-dict";

const BLOCKED_EN = "Too many attempts. Please wait 15 minutes and try again.";
const hash = bcrypt.hashSync("right-password", 4);
const baseUser = { id: "u1", email: "a@x.test", name: "A", image: null, role: "USER", passwordHash: hash, status: "ACTIVE", isActive: true };

const form = (f: Record<string, string>) => {
  const d = new FormData();
  for (const [k, v] of Object.entries(f)) d.set(k, v);
  return d;
};
const errorOf = (r: unknown) => ((r as { ok?: boolean; error?: string } | undefined)?.ok === false ? (r as { error: string }).error : "");
const login = (email: string, password = "wrong") => loginWithCredentials(null, form({ email, password }));

beforeEach(() => {
  resetRateLimits();
  vi.clearAllMocks();
  m.lang = "en";
  m.ip = "203.0.113.7";
  m.xff = null;
  m.findUnique.mockImplementation(async ({ where }: { where: { email?: string } }) => (where.email === "a@x.test" ? baseUser : null));
  m.tokenFind.mockResolvedValue(null);
});

describe("loginWithCredentials", () => {
  it("blocks the 6th attempt before any db or bcrypt work, in English", async () => {
    for (let i = 0; i < 5; i++) expect(await login("a@x.test")).toEqual({ ok: false, error: "Invalid email or password." });
    m.findUnique.mockClear();
    expect(await login("a@x.test", "right-password")).toEqual({ ok: false, error: BLOCKED_EN });
    expect(m.findUnique).not.toHaveBeenCalled();
  });

  it("returns the Arabic message for an Arabic visitor", async () => {
    m.lang = "ar";
    for (let i = 0; i < 5; i++) await login("a@x.test");
    expect(errorOf(await login("a@x.test"))).toMatch(/[\u0600-\u06FF].*15/);
  });

  it("normalises the email so case and spacing cannot dodge the limit", async () => {
    for (let i = 0; i < 5; i++) await login("A@x.test ");
    expect(errorOf(await login("a@x.test"))).toBe(BLOCKED_EN);
  });

  it("a success clears the email: 4 failures, success, then 5 more failures are allowed", async () => {
    for (let i = 0; i < 4; i++) await login("a@x.test");
    await login("a@x.test", "right-password");
    expect(m.redirect).toHaveBeenCalled();
    m.ip = "198.51.100.77"; // the IP key is deliberately not cleared, so use a fresh one to see the email counter is reset
    for (let i = 0; i < 5; i++) expect(errorOf(await login("a@x.test"))).toBe("Invalid email or password.");
    expect(errorOf(await login("a@x.test"))).toBe(BLOCKED_EN);
  });

  it("a suspended account with the right password is not counted as a failure", async () => {
    m.findUnique.mockResolvedValue({ ...baseUser, status: "SUSPENDED" });
    for (let i = 0; i < 8; i++) expect(errorOf(await login("a@x.test", "right-password"))).toMatch(/suspended/);
  });

  it("rotating spoofed IP headers cannot dodge the email limit", async () => {
    for (let i = 0; i < 5; i++) {
      m.ip = `198.51.100.${i}`;
      m.xff = `10.0.0.${i}`;
      await login("a@x.test");
    }
    m.ip = "198.51.100.200";
    m.xff = "10.9.9.9";
    expect(errorOf(await login("a@x.test"))).toBe(BLOCKED_EN);
  });

  it("blocks by IP alone across different emails", async () => {
    for (let i = 0; i < 5; i++) await login(`n${i}@x.test`);
    expect(errorOf(await login("fresh@x.test"))).toBe(BLOCKED_EN);
    m.ip = "198.51.100.1";
    expect(errorOf(await login("fresh@x.test"))).toBe("Invalid email or password.");
  });

  it("20 parallel attempts: at most 5 reach the credential check", async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => login("a@x.test")));
    expect(m.findUnique.mock.calls.length).toBeLessThanOrEqual(5);
    expect(results.filter((r) => errorOf(r) === BLOCKED_EN)).toHaveLength(15);
  });
});

describe("credentials callback (authorize) path", () => {
  const callbackReq = (ip: string) => new Request("http://t/api/auth/callback/credentials", { headers: { "cf-connecting-ip": ip } });

  it("is throttled directly, without going through the server action", async () => {
    for (let i = 0; i < 5; i++) expect(await m.authorize!({ email: "a@x.test", password: "wrong" }, callbackReq("1.2.3.4"))).toBeNull();
    m.findUnique.mockClear();
    await expect(m.authorize!({ email: "a@x.test", password: "right-password" }, callbackReq("5.6.7.8"))).rejects.toMatchObject({ code: "rate_limited" });
    expect(m.findUnique).not.toHaveBeenCalled();
  });

  it("malformed credentials count too", async () => {
    for (let i = 0; i < 5; i++) expect(await m.authorize!({ email: "nope", password: "" }, callbackReq("1.2.3.4"))).toBeNull();
    await expect(m.authorize!({ email: "other@x.test", password: "x" }, callbackReq("1.2.3.4"))).rejects.toMatchObject({ code: "rate_limited" });
  });
});

describe("requestPasswordReset", () => {
  it("counts every request and limits at 5", async () => {
    for (let i = 0; i < 5; i++) expect((await requestPasswordReset(null, form({ email: "a@x.test" }))).ok).toBe(true);
    expect(await requestPasswordReset(null, form({ email: "a@x.test" }))).toEqual({ ok: false, error: BLOCKED_EN });
  });

  it("an invalid email counts too", async () => {
    for (let i = 0; i < 5; i++) expect(errorOf(await requestPasswordReset(null, form({ email: "nope" })))).toBe("Enter a valid email address.");
    expect(errorOf(await requestPasswordReset(null, form({ email: "nope" })))).toBe(BLOCKED_EN);
  });

  it("rotating spoofed IPs cannot flood one inbox", async () => {
    for (let i = 0; i < 5; i++) {
      m.ip = `198.51.100.${i}`;
      await requestPasswordReset(null, form({ email: "a@x.test" }));
    }
    m.ip = "198.51.100.99";
    expect(errorOf(await requestPasswordReset(null, form({ email: "a@x.test" })))).toBe(BLOCKED_EN);
  });
});

describe("register", () => {
  const bad = { name: "Sam", email: "sam@x.test", password: "longenough1", confirm: "different" };

  it("counts failed attempts and then blocks before any database work", async () => {
    for (let i = 0; i < 5; i++) expect(await register(null, form(bad))).toEqual({ ok: false, error: "Passwords do not match." });
    m.findUnique.mockClear();
    expect(errorOf(await register(null, form(bad)))).toBe(BLOCKED_EN);
    expect(m.findUnique).not.toHaveBeenCalled();
  });

  it("an existing email counts as a failed attempt", async () => {
    const dup = { name: "Sam", email: "a@x.test", password: "longenough1", confirm: "longenough1" };
    for (let i = 0; i < 5; i++) expect(errorOf(await register(null, form(dup)))).toMatch(/already exists/);
    expect(errorOf(await register(null, form(dup)))).toBe(BLOCKED_EN);
  });

  it("rotating spoofed IPs cannot dodge the email limit", async () => {
    for (let i = 0; i < 5; i++) {
      m.ip = `198.51.100.${i}`;
      m.xff = `10.0.0.${i}`;
      await register(null, form(bad));
    }
    m.ip = "198.51.100.250";
    expect(errorOf(await register(null, form(bad)))).toBe(BLOCKED_EN);
  });
});

describe("resetPassword (reset-submit scope)", () => {
  const submit = (token = "tok") => resetPassword(null, form({ token, password: "longenough1", confirm: "longenough1" }));

  it("counts invalid tokens per IP and then blocks", async () => {
    for (let i = 0; i < 5; i++) expect(errorOf(await submit(`t${i}`))).toMatch(/invalid or has expired/);
    m.tokenFind.mockClear();
    expect(errorOf(await submit("t9"))).toBe(BLOCKED_EN);
    expect(m.tokenFind).not.toHaveBeenCalled();
    m.ip = "198.51.100.1";
    expect(errorOf(await submit("t9"))).toMatch(/invalid or has expired/);
  });

  it("a successful reset gives its booked attempt back", async () => {
    for (let i = 0; i < 4; i++) await submit(`t${i}`);
    m.tokenFind.mockResolvedValue({ id: "r1", userId: "u1", usedAt: null, expiresAt: new Date(Date.now() + 60_000) });
    expect((await submit("good")).ok).toBe(true);
    m.tokenFind.mockResolvedValue(null);
    // 4 failures are still booked (not 5): the success did not push the IP into a block, and one more failure is still allowed.
    expect(errorOf(await submit("x0"))).toMatch(/invalid or has expired/);
    expect(errorOf(await submit("x1"))).toBe(BLOCKED_EN);
  });
});

describe("action messages follow the language cookie", () => {
  const AR = /[\u0600-\u06FF]/;

  it("English output is unchanged", async () => {
    expect(errorOf(await requestPasswordReset(null, form({ email: "nope" })))).toBe("Enter a valid email address.");
    expect(errorOf(await register(null, form({ name: "Al", email: "a@x.test", password: "longenough1", confirm: "other-pass-1" })))).toBe("Passwords do not match.");
    expect(errorOf(await register(null, form({ name: "A", email: "a@x.test", password: "longenough1", confirm: "longenough1" })))).toBe("Name is too short");
    expect(errorOf(await register(null, form({ name: "Alex", email: "a@x.test", password: "short", confirm: "short" })))).toBe("Password must be at least 8 characters");
    expect(errorOf(await resetPassword(null, form({ token: "t", password: "longenough1", confirm: "longenough1" })))).toBe("This reset link is invalid or has expired.");
  });

  it("Arabic visitors get Arabic for sign-in, sign-up and reset results", async () => {
    m.lang = "ar";
    expect(errorOf(await login("a@x.test"))).toBe(translate("ar", "err.auth.invalid"));
    expect(errorOf(await requestPasswordReset(null, form({ email: "nope" })))).toBe(translate("ar", "err.auth.emailDot"));
    expect(errorOf(await register(null, form({ name: "Alex", email: "a@x.test", password: "longenough1", confirm: "other-pass-1" })))).toBe(translate("ar", "err.passwords"));
    expect(errorOf(await register(null, form({ name: "A", email: "a@x.test", password: "longenough1", confirm: "longenough1" })))).toMatch(AR);
    expect(errorOf(await resetPassword(null, form({ token: "t", password: "longenough1", confirm: "longenough1" })))).toBe(translate("ar", "err.auth.resetInvalid"));
    const sent = await requestPasswordReset(null, form({ email: "a@x.test" }));
    expect(sent).toMatchObject({ ok: true, message: translate("ar", "msg.auth.resetSent") });
  });
});
