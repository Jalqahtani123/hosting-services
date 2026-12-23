/**
 * Canonical presence and origin come from the SERVER's AUTH_PUBLIC_URL / AUTH_URL / NEXTAUTH_URL / APP_URL.
 * When AUTH_URL is set in the runner env it must equal the server's, or the origin assertion below fails.
 */
import { test, expect, CREDS, BASE, login } from "./fixtures";

test("storefront has social metadata and no localhost leakage", async ({ page }) => {
  await page.goto(`${BASE}/`);
  for (const sel of ['meta[property="og:title"]', 'meta[property="og:description"]', 'meta[property="og:site_name"]', 'meta[name="twitter:card"]']) {
    await expect(page.locator(sel)).toHaveAttribute("content", /.+/);
  }
  const base = new URL(BASE);
  const baseIsLocal = base.hostname === "localhost" || base.hostname === "127.0.0.1";
  if (!baseIsLocal) {
    const contents = await page.locator("meta[content]").evaluateAll((els) => els.map((e) => e.getAttribute("content") ?? ""));
    expect(contents.filter((c) => c.includes("localhost"))).toEqual([]);
  }
  if (await page.locator('link[rel="canonical"]').count()) {
    const href = (await page.locator('link[rel="canonical"]').first().getAttribute("href")) ?? "";
    const url = new URL(href); // throws when not absolute
    expect(url.origin).toBe(base.origin);
    if (process.env.AUTH_URL) expect(url.origin).toBe(new URL(process.env.AUTH_URL).origin);
    if (!baseIsLocal) expect(href).not.toContain("localhost");
  }
});

test("/plans og:title is the page's own title without the brand suffix", async ({ page }) => {
  await page.goto(`${BASE}/plans`);
  const og = await page.locator('meta[property="og:title"]').getAttribute("content");
  const site = await page.locator('meta[property="og:site_name"]').getAttribute("content");
  const title = await page.title();
  expect(og).toBeTruthy();
  expect(site).toBeTruthy();
  expect(title).toBe(`${og} · ${site}`);
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", /.+/);
});

test("/demo stays noindex", async ({ page }) => {
  await page.goto(`${BASE}/demo`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});

test("admin appearance has no horizontal overflow at 390", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, ...CREDS.admin);
  await page.goto(`${BASE}/admin/appearance`);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
});

test("admin servers page: ZIP link only where a data folder exists", async ({ page }) => {
  await login(page, ...CREDS.admin);
  await page.goto(`${BASE}/admin/servers`);
  const mockRows = page.locator("tr", { hasText: "MOCK" });
  await expect(mockRows.first()).toBeVisible({ timeout: 20_000 });
  expect(await mockRows.count()).toBeGreaterThan(0);
  // The link is rendered iff the server has a folder; the download route must agree (200 with link, 404 without).
  const rows = page.locator('tr[data-testid], tr:has([data-testid^="terminate-"])');
  const n = await rows.count();
  for (let i = 0; i < n; i++) {
    const row = rows.nth(i);
    const terminate = await row.locator('[data-testid^="terminate-"]').first().getAttribute("data-testid");
    if (!terminate) continue;
    const id = terminate.replace("terminate-", "");
    const hasLink = (await row.locator(`[data-testid="download-zip-${id}"]`).count()) > 0;
    const url = `/api/admin/servers/${id}/download`;
    let status: number;
    if (hasLink) {
      // Read only the status, then abort so a 200 does not stream the whole ZIP.
      status = await page.evaluate(async (u) => {
        const c = new AbortController();
        const r = await fetch(u, { signal: c.signal });
        c.abort();
        return r.status;
      }, url);
    } else {
      // page.request (not in-page fetch) so the expected 404 is not logged as a browser console error.
      status = (await page.request.get(`${BASE}${url}`)).status();
    }
    expect(hasLink, `server ${id} link vs route status ${status}`).toBe(status === 200);
  }
});
