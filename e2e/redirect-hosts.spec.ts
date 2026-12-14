/**
 * Regression test: the panel must never send the browser to localhost (or any other host) when it is
 * reached on the LAN as http://192.168.100.236:3084 or through the Cloudflare Tunnel as
 * https://servers.driftpvp.fun — across tab switches, reloads, session refreshes, login, logout,
 * revoked sessions and OAuth. Every request, navigation, Location header and server-action redirect
 * is recorded and checked.
 *
 * Needs the demo seed (player/admin accounts) and, for the OAuth check, DISCORD_CLIENT_ID/SECRET set
 * (any dummy values). Set E2E_WAIT_REFRESH=false to skip the 60-second JWT refresh step.
 */
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const PROXY = `http://127.0.0.1:${process.env.E2E_PROXY_PORT || 8899}`;
const HOSTS = ["http://192.168.100.236:3084", "https://servers.driftpvp.fun"];
const ALLOWED_THIRD_PARTY = /discord\.com|mc-heads\.net|modrinth\.com/;

test.afterAll(async () => prisma.$disconnect());

function track(ctx: BrowserContext, origin: string) {
  const leaks: string[] = [];
  const bad = (u: string) => /localhost|127\.0\.0\.1|0\.0\.0\.0/.test(u) || (/^https?:/.test(u) && !u.startsWith(origin) && !ALLOWED_THIRD_PARTY.test(u));
  ctx.on("request", (r) => bad(r.url()) && leaks.push(`request ${r.url()}`));
  ctx.on("response", (r) => {
    const loc = r.headers()["location"];
    if (loc && bad(new URL(loc, r.url()).href)) leaks.push(`Location ${loc} (from ${r.url()})`);
    const action = r.headers()["x-action-redirect"];
    if (action && bad(new URL(action.split(";")[0], r.url()).href)) leaks.push(`server-action redirect ${action}`);
  });
  const watch = (p: Page) => p.on("framenavigated", (f) => f === p.mainFrame() && bad(f.url()) && leaks.push(`navigated ${f.url()}`));
  ctx.pages().forEach(watch);
  ctx.on("page", watch);
  return leaks;
}

async function expectAt(page: Page, origin: string, path: string) {
  await page.waitForURL((u) => u.origin === origin && u.pathname.startsWith(path), { timeout: 20_000 });
  expect(new URL(page.url()).origin).toBe(origin);
}

async function login(page: Page, base: string, email: string, password: string) {
  await page.goto(`${base}/login`);
  await page.fill("input[name=email]", email);
  await page.fill("input[name=password]", password);
  await page.click('button:has-text("Sign in")');
  await expectAt(page, new URL(base).origin, "/dashboard");
}

for (const BASE of HOSTS) {
  const origin = new URL(BASE).origin;

  test.describe(`stays on ${origin}`, () => {
    test.use({ proxy: { server: PROXY, bypass: "<-loopback>" }, ignoreHTTPSErrors: true });

    test("tabs, reloads, session refresh, revocation, login and logout never leave the host", async ({ context, page }) => {
      const leaks = track(context, origin);

      // signed-out visit to a protected page → this host's login page, callbackUrl kept
      await page.goto(`${BASE}/dashboard/wallet`);
      await expectAt(page, origin, "/login");
      expect(new URL(page.url()).searchParams.get("callbackUrl")).toMatch(/^\/dashboard\/wallet/);

      // OAuth authorize request carries this host's callback URL
      const discord = page.getByRole("button", { name: /Continue with Discord/ });
      if (await discord.count()) {
        let redirectUri: string | null = null;
        await context.route(/discord\.com/, (r) => {
          redirectUri = new URL(r.request().url()).searchParams.get("redirect_uri");
          return r.abort();
        });
        await discord.click();
        await expect.poll(() => redirectUri, { timeout: 15_000 }).toBe(`${origin}/api/auth/callback/discord`);
        await context.unroute(/discord\.com/);
      }

      // sign in, then switch dashboard tabs
      await login(page, BASE, "player@example.com", "Player123!");
      for (const [name, path] of [["Wallet", "/dashboard/wallet"], ["Support", "/dashboard/support"], ["Account", "/dashboard/account"], ["Overview", "/dashboard"]] as const) {
        await page.getByRole("link", { name, exact: true }).first().click();
        await page.waitForURL((u) => u.pathname === path);
        await expectAt(page, origin, path);
      }

      // server panel tools + reloads
      const server = await prisma.server.findFirstOrThrow({ where: { name: "DriftPVP Practice" } });
      await page.goto(`${BASE}/dashboard/servers/${server.id}`);
      for (const tool of ["Files", "Schedules", "Billing & Renewal", "Console"]) {
        await page.locator('nav[aria-label="Server tools"]').getByRole("button", { name: tool, exact: true }).click();
        await page.reload();
        await expectAt(page, origin, `/dashboard/servers/${server.id}`);
      }

      // a second browser tab, switching back and forth, and a middleware redirect
      const tab2 = await context.newPage();
      await tab2.goto(`${BASE}/dashboard/wallet`);
      await expectAt(tab2, origin, "/dashboard/wallet");
      await page.bringToFront();
      await page.reload();
      await tab2.bringToFront();
      await tab2.goto(`${BASE}/admin`); // players are bounced to their dashboard
      await expectAt(tab2, origin, "/dashboard");
      const session = await page.evaluate(async () => (await fetch("/api/auth/session")).json());
      expect(session?.user?.email).toBe("player@example.com");
      await tab2.close();

      // the JWT re-checks role/session after 60 s and re-issues the cookie
      if (process.env.E2E_WAIT_REFRESH !== "false") {
        await page.waitForTimeout(62_000);
        await page.goto(`${BASE}/dashboard/support`);
        await expectAt(page, origin, "/dashboard/support");
        await page.evaluate(async () => fetch("/api/auth/session"));
        await page.reload();
        await expectAt(page, origin, "/dashboard/support");
      }

      // session revoked from another device → /signed-out → this host's login page
      const player = await prisma.user.findUniqueOrThrow({ where: { email: "player@example.com" } });
      await prisma.userSession.updateMany({ where: { userId: player.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await page.goto(`${BASE}/dashboard/account`);
      await expectAt(page, origin, "/login");

      // log in again (server action) and log out (Auth.js)
      await login(page, BASE, "player@example.com", "Player123!");
      await page.click('button[aria-label="Sign out"]');
      await page.waitForURL((u) => !u.pathname.startsWith("/dashboard"));
      await expectAt(page, origin, "/");
      await page.goto(`${BASE}/dashboard`);
      await expectAt(page, origin, "/login");

      // admin pages
      await login(page, BASE, "admin@example.com", "ChangeMe123!");
      for (const p of ["/admin", "/admin/servers", "/admin/operations", "/admin/tickets"]) {
        await page.goto(`${BASE}${p}`);
        await expectAt(page, origin, p);
      }

      // revoked while the 60 s re-check is due: the stale cookie must be cleared, not loop /login ⇄ /admin
      if (process.env.E2E_WAIT_REFRESH !== "false") {
        await page.waitForTimeout(62_000);
        const admin = await prisma.user.findUniqueOrThrow({ where: { email: "admin@example.com" } });
        await prisma.userSession.updateMany({ where: { userId: admin.id, revokedAt: null }, data: { revokedAt: new Date() } });
        await page.goto(`${BASE}/admin/servers`);
        await expectAt(page, origin, "/login");
        await login(page, BASE, "admin@example.com", "ChangeMe123!");
      }

      // logout
      await page.click('button[aria-label="Sign out"]');
      await page.waitForURL((u) => !u.pathname.startsWith("/admin"));
      await expectAt(page, origin, "/");

      expect([...new Set(leaks)], `left ${origin}`).toEqual([]);
    });

    test("Auth.js endpoints answer with this host, never the container's internal origin", async ({ request }) => {
      for (const path of ["/api/auth/signin", "/api/auth/csrf", "/api/auth/error", "/api/auth/callback/discord?code=x&state=y"]) {
        const res = await request.get(`${BASE}${path}`, { maxRedirects: 0 });
        const loc = res.headers()["location"];
        if (loc) expect(new URL(loc, BASE).origin, `${path} Location`).toBe(origin);
        const cookies = res.headersArray().filter((h) => h.name.toLowerCase() === "set-cookie").map((h) => decodeURIComponent(h.value));
        for (const c of cookies.filter((c) => /callback-url=/.test(c))) expect(c, `${path} callback-url cookie`).toContain(`callback-url=${origin}`);
      }
    });
  });
}
