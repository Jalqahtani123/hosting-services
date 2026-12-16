/**
 * Package & Pricing Studio: admin creates a package, switches the mode, customers see it; typed delete confirmation.
 */
import { BASE, CREDS, expect, login, prisma, test } from "./fixtures";

test.afterAll(async () => {
  await prisma.customPlanConfig.updateMany({ data: { packageMode: "SLIDER_ONLY" } });
  await prisma.plan.deleteMany({ where: { name: "E2E Starter" } });
  await prisma.$disconnect();
});
test.describe.configure({ mode: "serial" });

test("admin creates a package, makes it visible and switches to packages + slider", async ({ page }) => {
  await login(page, ...CREDS.admin);
  await page.goto(BASE + "/admin/plans");
  await page.getByTestId("package-new").click();
  await page.getByTestId("pkg-name").fill("E2E Starter");
  await page.getByTestId("pkg-name-ar").fill("باقة تجريبية");
  await page.getByTestId("pkg-price").fill("24.50");
  await page.getByTestId("pkg-ram").fill("4");
  await page.getByTestId("pkg-vcpu").fill("3");
  await page.getByTestId("pkg-players").fill("40");
  await page.getByTestId("pkg-storage").fill("50");
  await page.getByTestId("pkg-save").click();
  const row = page.getByTestId("package-list").getByText("E2E Starter");
  await expect(row).toBeVisible();
  await page.getByRole("switch").first().click(); // visibility toggle of the first row
  await page.getByTestId("mode-PACKAGES_AND_SLIDER").click();
  await page.getByTestId("sticky-save").click();
  await expect(page.getByTestId("sticky-save-bar")).toBeHidden();
});

test("plans page shows the package, /configure the Custom RAM slider, /dashboard/deploy forwards to /configure", async ({ page }) => {
  await login(page, ...CREDS.admin);
  await page.goto(BASE + "/dashboard/deploy");
  await expect(page).toHaveURL(/\/configure/);
  await expect(page.getByTestId("custom-ram-section")).toBeVisible();
  await page.goto(BASE + "/plans");
  await expect(page.getByTestId("package-cards")).toContainText("E2E Starter");
  await page.getByTestId("package-cards").getByText("E2E Starter").click();
  await expect(page.getByTestId("summary-vcpu")).toContainText("3");
  await expect(page.getByTestId("summary-players")).toContainText("40");
  await expect(page.getByTestId("summary-price")).toContainText("24.50");
});

test("deleting a package needs the typed name", async ({ page }) => {
  await login(page, ...CREDS.admin);
  await page.goto(BASE + "/admin/plans");
  await page.getByRole("button", { name: "Delete E2E Starter" }).click();
  await expect(page.getByTestId("confirm-ok")).toBeDisabled();
  await page.getByTestId("confirm-input").fill("E2E Starter");
  await page.getByTestId("confirm-ok").click();
  await expect(page.getByTestId("package-list").getByText("E2E Starter")).toHaveCount(0);
});
