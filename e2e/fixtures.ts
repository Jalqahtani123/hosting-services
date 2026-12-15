/**
 * Shared Playwright fixtures: every test fails on ANY browser console error or uncaught page error,
 * plus small helpers (login, Prisma access). Requires the app running with the test fixtures:
 *   npx tsx prisma/seed-test.ts && PORT=3080 node .next/standalone/server.js
 */
import { test as base, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

export const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3080";
export const prisma = new PrismaClient();
export const CREDS = {
  admin: ["admin@example.com", "ChangeMe123!"],
  staff: ["staff@example.com", "Staff123!"],
  player: ["player@example.com", "Player123!"],
} as const;

const IGNORED = /mc-heads\.net|crafatar\.com/;

export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
      page.on("console", (m) => {
        if (m.type() === "error" && !IGNORED.test(m.location()?.url ?? "")) errors.push(`console: ${m.text()} @ ${m.location()?.url ?? "?"}`);
      });
      await use(errors);
      expect(errors, "browser console / page errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function login(page: Page, email: string, password: string, expectPath = "/dashboard") {
  await page.goto(`${BASE}/login`);
  await page.fill("input[name=email]", email);
  await page.fill("input[name=password]", password);
  await page.click('button:has-text("Sign in")');
  await page.waitForURL((u) => u.pathname.startsWith(expectPath), { timeout: 20_000 });
}

export async function logout(page: Page) {
  await page.click('button[aria-label="Sign out"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/dashboard") && !u.pathname.startsWith("/admin"), { timeout: 20_000 });
}
