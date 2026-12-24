import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { securityHeaders, requestIsHttps } from "@/lib/security-headers";

let session: { user?: { role?: string; mfaPending?: boolean } } | null = null;
vi.mock("next-auth", () => ({
  default: () => ({
    auth: (handler: (req: unknown) => unknown) => (req: NextRequest) => handler(Object.assign(req, { auth: session })),
  }),
}));
vi.mock("@/auth.config", () => ({ default: {} }));
vi.mock("../src/auth.config", () => ({ default: {} }));

const ALL = ["X-Frame-Options", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy"];

describe("securityHeaders()", () => {
  it("emits the four baseline headers, without HSTS, over http", () => {
    const h = securityHeaders({ isHttps: false });
    for (const k of ALL) expect(h[k], k).toBeTruthy();
    expect(h["X-Frame-Options"]).toBe("SAMEORIGIN");
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Strict-Transport-Security"]).toBeUndefined();
  });
  it("adds HSTS (no preload, no includeSubDomains) only over https", () => {
    const h = securityHeaders({ isHttps: true });
    expect(h["Strict-Transport-Security"]).toBe("max-age=31536000");
    expect(Object.keys(h)).toHaveLength(5);
  });
  it("never sets a Content-Security-Policy", () => {
    expect(Object.keys(securityHeaders({ isHttps: true })).join()).not.toMatch(/content-security-policy/i);
  });
  it("Permissions-Policy keeps copy buttons and console fullscreen working and disables the rest", () => {
    const pp = securityHeaders({ isHttps: false })["Permissions-Policy"];
    expect(pp).toContain("clipboard-write=(self)");
    expect(pp).toContain("fullscreen=(self)");
    for (const f of ["camera=()", "microphone=()", "geolocation=()", "payment=()"]) expect(pp).toContain(f);
  });
});

describe("requestIsHttps()", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  it("detects https from x-forwarded-proto or the URL, not from plain LAN http", () => {
    expect(requestIsHttps(h({ host: "servers.driftpvp.fun", "x-forwarded-proto": "https" }), { protocol: "http:" })).toBe(true);
    expect(requestIsHttps(h({ host: "x" }), { protocol: "https:" })).toBe(true);
    expect(requestIsHttps(h({ host: "192.168.1.5:3084" }), { protocol: "http:" })).toBe(false);
    expect(requestIsHttps(h({ host: "192.168.1.5:3084", "x-forwarded-proto": "http" }), { protocol: "http:" })).toBe(false);
  });
});

describe("middleware", () => {
  beforeEach(() => {
    session = null;
  });
  async function run(path: string, headers: Record<string, string> = {}) {
    const { default: middleware } = await import("../src/middleware");
    const req = new NextRequest(`http://localhost:3000${path}`, { headers: { host: "servers.driftpvp.fun", ...headers } });
    return (await middleware(req, {} as never)) as Response;
  }
  const expectHeaders = (res: Response, hsts: boolean) => {
    for (const k of ALL) expect(res.headers.get(k), k).toBeTruthy();
    expect(res.headers.get("Strict-Transport-Security")).toBe(hsts ? "max-age=31536000" : null);
  };

  it("public page (pass-through)", async () => {
    const res = await run("/", { "x-forwarded-proto": "https" });
    expect(res.status).toBe(200);
    expectHeaders(res, true);
  });
  it("API route and webhook paths are not auth-gated and carry headers", async () => {
    for (const p of ["/api/servers", "/api/webhooks/stripe", "/api/webhooks/skipcash"]) {
      const res = await run(p, { "x-forwarded-proto": "https" });
      expect(res.status, p).toBe(200);
      expect(res.headers.get("location")).toBeNull();
      expectHeaders(res, true);
    }
  });
  it("redirect (anonymous user on a gated page) carries headers, on the public origin", async () => {
    const res = await run("/dashboard", { "x-forwarded-proto": "https" });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("https://servers.driftpvp.fun/login");
    expectHeaders(res, true);
  });
  it("gated pass-through for a signed-in user and plain-HTTP LAN access (no HSTS)", async () => {
    session = { user: { role: "ADMIN" } };
    const res = await run("/admin", { host: "192.168.1.5:3084" });
    expect(res.status).toBe(200);
    expectHeaders(res, false);
  });
  it("mfa-pending redirect and role redirect carry headers", async () => {
    session = { user: { mfaPending: true } };
    expectHeaders(await run("/dashboard"), false);
    session = { user: { role: "USER" } };
    const res = await run("/admin");
    expect(res.status).toBe(307);
    expectHeaders(res, false);
  });
});

describe("middleware matcher", () => {
  it("covers pages and API routes, skips static assets and files", async () => {
    const { config } = await import("../src/middleware");
    const re = new RegExp(`^${config.matcher[0]}$`);
    for (const p of ["/", "/dashboard", "/api/webhooks/stripe", "/demo"]) expect(re.test(p), p).toBe(true);
    for (const p of ["/_next/static/chunks/a.js", "/_next/image", "/sw.js", "/manifest.webmanifest", "/icons/a.png"]) expect(re.test(p), p).toBe(false);
  });
});
