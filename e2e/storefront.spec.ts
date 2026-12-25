import { BASE, expect, prisma, test } from "./fixtures";

test.afterAll(() => prisma.$disconnect());

test("homepage shows the live DriftPVP network with all five official modes", async ({ page }) => {
  await page.goto(BASE + "/");
  const showcase = page.getByTestId("network-showcase");
  await expect(showcase).toBeVisible();
  for (const slug of ["velocity", "lobby", "practice", "boxpvp", "lifesteal"]) await expect(page.getByTestId(`network-card-${slug}`)).toBeVisible();
  await expect(page.getByTestId("network-total")).toContainText(/Players Online/i);
  await expect(page.getByTestId("network-card-practice")).toContainText("1.8 – 1.21.11");
});

test("build-your-own configurator: 5 QAR/GB with auto vCPU and NVMe", async ({ page }) => {
  await page.goto(BASE + "/order");
  const slider = page.getByTestId("ram-slider").first();
  await expect(slider).toBeVisible();
  // jump to 6 GB with the keyboard (role=slider)
  await slider.focus();
  await page.keyboard.press("Home");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("ram-value").first()).toHaveText("6");
  const summary = page.getByTestId("order-summary").first();
  await expect(summary.getByTestId("limit-qty-vcpu")).toContainText("3");
  await expect(summary.getByTestId("limit-qty-disk")).toContainText("60");
  await expect(summary.getByTestId("summary-math")).toContainText(/6 GB × 5/);
  await expect(summary.getByTestId("summary-price")).toContainText("30");
  await page.getByTestId("ram-plus").first().click();
  await expect(page.getByTestId("ram-value").first()).toHaveText("7");
  await expect(summary.getByTestId("summary-price")).toContainText("35");
  await expect(page.getByTestId("software-PAPER")).toBeVisible();
  await expect(page.getByTestId("software-BEDROCK_GEYSER")).toBeVisible();
});

test("EN | عربي switch mirrors the storefront to RTL and back", async ({ page }) => {
  await page.goto(BASE + "/");
  await page.getByTestId("lang-switch").click();
  await expect(page.locator('[data-lang="ar"][dir="rtl"]')).toBeVisible();
  // the whole document follows the cookie too, not just the storefront wrapper
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("network-card-lifesteal")).toContainText("لايف ستيل");
  await page.getByTestId("lang-switch").click();
  await expect(page.locator('[data-lang="en"][dir="ltr"]')).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

test("/servers shows the network showcase above the community directory; /deploy redirects to /order", async ({ page }) => {
  await page.goto(BASE + "/servers");
  await expect(page.getByTestId("network-showcase")).toBeVisible();
  await page.goto(BASE + "/deploy?ram=8");
  await expect(page).toHaveURL(/\/order\?ram=8/);
  await expect(page.getByTestId("ram-value").first()).toHaveText("8");
});

test("home trust row and /configure hosting strip render without overflow at 390", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE + "/");
  await expect(page.getByTestId("trust-badges")).toBeVisible();
  await expect(page.getByTestId("trust-badges").locator("li")).toHaveCount(4);
  await page.goto(BASE + "/configure");
  await expect(page.getByTestId("hosting-strip")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});
