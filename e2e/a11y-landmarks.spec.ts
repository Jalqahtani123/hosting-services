import { BASE, CREDS, expect, login, prisma, test } from "./fixtures";

test.afterAll(() => prisma.$disconnect());

const PUBLIC = ["/", "/plans", "/login", "/register", "/servers", "/status", "/demo"];

for (const path of PUBLIC) {
  test(`landmarks and skip link on ${path}`, async ({ page }) => {
    await page.goto(BASE + path);
    await expect(page.locator("h1:visible")).toHaveCount(1);
    await expect(page.locator("main")).toHaveCount(1);
    await page.keyboard.press("Tab");
    const skip = page.locator("a[href='#main']").first();
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    await page.keyboard.press("Enter");
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("MAIN");
  });
}

test("admin appearance preview does not add a second h1", async ({ page }) => {
  await login(page, ...CREDS.admin);
  await page.goto(BASE + "/admin/appearance");
  await expect(page.locator("h1:visible")).toHaveCount(1);
  await expect(page.locator("main")).toHaveCount(1);
});

test("404 page has one h1 and one main (no skip link: the page is a single card)", async ({ page, consoleErrors }) => {
  const res = await page.goto(BASE + "/does-not-exist-404");
  expect(res?.status()).toBe(404);
  await expect(page.locator("h1:visible")).toHaveCount(1);
  await expect(page.locator("main")).toHaveCount(1);
  await expect(page).toHaveTitle(/Page not found/);
  // the browser logs the 404 status of the document itself as a console error: expected here
  consoleErrors.length = 0;
});

test("real server panel has exactly one main, one h1 and a working skip link", async ({ page }) => {
  await login(page, ...CREDS.player);
  const link = page.locator("a[href^='/dashboard/servers/']").first();
  await page.goto(BASE + (await link.getAttribute("href")));
  await expect(page.locator("main")).toHaveCount(1);
  await expect(page.locator("h1:visible")).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect(page.locator("a[href='#main']").first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("MAIN");
});

test("notFound() inside the admin shell renders one main and one h1 (no nested landmark)", async ({ page, consoleErrors }) => {
  await login(page, ...CREDS.admin);
  const res = await page.goto(BASE + "/admin/users/00000000-0000-4000-8000-000000000000/view");
  // loading.tsx streams the shell first, so the HTTP status is already committed (200); assert the rendered 404 instead.
  expect(res).not.toBeNull();
  await expect(page.locator("h1:visible")).toHaveText("404");
  await expect(page.locator("main")).toHaveCount(1);
  await expect(page.locator("h1:visible")).toHaveCount(1);
  await expect(page.locator("main main")).toHaveCount(0);
  consoleErrors.length = 0;
});

test("Arabic storefront: translated skip link sits at the inline-start (right) edge when focused", async ({ page }) => {
  await page.context().addCookies([{ name: "lang", value: "ar", url: BASE }]);
  await page.goto(BASE + "/plans");
  await page.keyboard.press("Tab");
  const skip = page.locator("a[href='#main']").first();
  await expect(skip).toBeFocused();
  await expect(skip).toHaveText("تخطَّ إلى المحتوى");
  const box = await skip.boundingBox();
  const vw = page.viewportSize()!.width;
  expect(box).not.toBeNull();
  // start-3 = 12px from the inline-start edge, which is the right edge in RTL
  expect(vw - (box!.x + box!.width)).toBeLessThan(40);
  expect(box!.x).toBeGreaterThan(vw / 2);
});
