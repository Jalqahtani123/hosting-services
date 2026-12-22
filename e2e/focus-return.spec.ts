/**
 * Focus return / focus-in for the shared Modal and Drawer (src/components/ui/primitives.tsx).
 * Needs the seeded DB and the app on E2E_BASE_URL (see e2e/fixtures.ts). Run with the 'default' project:
 *   npx playwright test -c e2e/playwright.config.ts e2e/focus-return.spec.ts
 */
import type { Locator, Page } from "@playwright/test";
import { BASE, CREDS, expect, login, test } from "./fixtures";

/** True when document.activeElement is exactly `loc`'s element. */
const isActive = (loc: Locator) => loc.evaluate((el) => el === document.activeElement);
const insideDialog = (page: Page) => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
const activeIsBody = (page: Page) => page.evaluate(() => document.activeElement === document.body || document.activeElement === null);

/** Press on the backdrop's top-left corner (outside the centered panel / the drawer). */
async function clickBackdropCorner(page: Page) {
  await page.mouse.click(3, 3);
}

test.describe("modal focus return (player)", () => {
  test("Add funds: Escape and outside click restore focus to the opener, Tab stays inside", async ({ page }) => {
    await login(page, CREDS.player[0], CREDS.player[1]);
    const opener = page.getByRole("button", { name: "Add funds" }).first();
    await expect(opener).toBeVisible();
    await page.waitForFunction(() => document.querySelector('button[aria-label="Add funds"]') && Object.keys(document.querySelector('button[aria-label="Add funds"]')!).some((k) => k.startsWith("__reactProps")));

    await opener.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect.poll(() => insideDialog(page)).toBe(true);
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      expect(await insideDialog(page)).toBe(true);
    }

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => isActive(opener)).toBe(true);

    await opener.click();
    await expect(dialog).toBeVisible();
    await clickBackdropCorner(page);
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => isActive(opener)).toBe(true);
    expect(await activeIsBody(page)).toBe(false);
  });

  test("a press inside the panel never closes it", async ({ page }) => {
    await login(page, CREDS.player[0], CREDS.player[1]);
    await page.getByRole("button", { name: "Add funds" }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("heading").first().click();
    await expect(dialog).toBeVisible();
  });
});

test.describe("drawer focus (admin)", () => {
  test("user drawer takes focus within 600 ms; Escape and outside click give it back", async ({ page }) => {
    await login(page, CREDS.admin[0], CREDS.admin[1]);
    await page.goto(`${BASE}/admin/users`);
    const rows = page.locator("table.data-table tbody tr");
    await expect(rows.first()).toBeVisible();
    await page.waitForFunction(() => {
      const el = document.querySelector("table.data-table tbody tr");
      return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
    });
    const drawer = page.getByRole("dialog").filter({ hasText: "User details" });

    for (const how of ["escape", "outside"] as const) {
      await rows.first().click();
      await expect(drawer).toBeVisible();
      await expect.poll(() => insideDialog(page), { timeout: 600 }).toBe(true);
      if (how === "escape") await page.keyboard.press("Escape");
      else await page.mouse.click(3, 3);
      await expect(drawer).toBeHidden();
      // Table rows are not focusable, so the opener is <body>: focus must at least have left the closed drawer without error.
      await expect.poll(() => insideDialog(page), { timeout: 2000 }).toBe(false);
    }
  });
});

test.describe("demo editor modal (no login)", () => {
  test("outside click and Escape return focus to the Edit button; nested discard dialog restores to the editor first", async ({ page }) => {
    await page.goto(`${BASE}/demo?tab=files`);
    await expect(page.getByTestId("demo-banner")).toBeVisible();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-demo-tab="console"]');
      return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
    });
    const edit = page.getByTestId("demo-fm-edit-server.properties");
    const editor = page.getByTestId("demo-fm-editor");

    await edit.click();
    await expect(editor).toBeVisible();
    await expect.poll(() => insideDialog(page)).toBe(true);
    await clickBackdropCorner(page);
    await expect(editor).toHaveCount(0);
    await expect.poll(() => isActive(edit)).toBe(true);

    await edit.click();
    await expect(editor).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(editor).toHaveCount(0);
    await expect.poll(() => isActive(edit)).toBe(true);

    // Nested: dirty editor + close => discard confirm; cancelling it must put focus back inside the editor.
    await edit.click();
    const area = page.getByRole("textbox", { name: "Edit server.properties" });
    await area.fill("motd=changed\n");
    await page.keyboard.press("Escape");
    const confirmDialog = page.getByRole("dialog").last();
    await expect(confirmDialog).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(editor).toBeVisible();
    expect(await insideDialog(page)).toBe(true);
  });
});
