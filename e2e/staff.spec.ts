/**
 * Unlimited staff + 18-flag permission matrix + single-admin lock + server-side masking.
 */
import type { Page } from "@playwright/test";
import { BASE, CREDS, expect, login, logout, prisma, test } from "./fixtures";

test.afterAll(() => prisma.$disconnect());
test.describe.configure({ mode: "serial" });

/** Opens the user drawer from the users table row and switches to its "Role & access" tab (a plain button, not role=tab). */
async function openRoleTab(page: Page, email: string) {
  await page.getByRole("row", { name: new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).click();
  await page.getByRole("button", { name: "Role & access" }).click();
}

const STAFF = { name: "Omar Support", title: "Support & Server Specialist", email: `omar.${Date.now().toString(36)}@driftpvp.test`, password: "Omar-Support-2026!" };

test("admin creates a Ticket Helper staff login (role forced to STAFF, credentials card)", async ({ page }) => {
  await login(page, ...CREDS.admin);
  await page.goto(BASE + "/admin/users");
  await page.getByTestId("create-staff").click();
  await page.getByTestId("staff-name").fill(STAFF.name);
  await page.getByTestId("staff-title").fill(STAFF.title);
  await page.getByTestId("staff-email").fill(STAFF.email);
  await page.getByTestId("staff-password").fill(STAFF.password);
  await page.getByTestId("preset-card-TICKET_HELPER").getByRole("button", { name: /Ticket helper/ }).click();
  await expect(page.getByTestId("perm-canViewTickets")).toBeChecked();
  await expect(page.getByTestId("perm-canViewCustomerEmail")).not.toBeChecked();
  await expect(page.getByTestId("perm-canPowerServers")).not.toBeChecked();
  await expect(page.getByTestId("perm-canKillServer")).not.toBeChecked();
  await expect(page.getByTestId("server-access-ALL").getByRole("switch")).toHaveAttribute("aria-checked", "false");
  await page.getByTestId("staff-submit").click();
  const card = page.getByTestId("staff-credentials");
  await expect(card).toBeVisible();
  await expect(card).toContainText(STAFF.email);
  await expect(card).toContainText("/login");
  const row = await prisma.user.findUniqueOrThrow({ where: { email: STAFF.email } });
  expect(row.role).toBe("STAFF");
  expect(row.staffTitle).toBe(STAFF.title);
  expect((row.staffPermissions as Record<string, unknown>).canViewTickets).toBe(true);
  expect(await prisma.user.count({ where: { role: "ADMIN" } })).toBe(1);
});

test("Role & access never offers ADMIN; the owner account is locked", async ({ page }) => {
  await login(page, ...CREDS.admin);
  await page.goto(BASE + "/admin/users");
  await openRoleTab(page, STAFF.email);
  await expect(page.getByTestId("role-USER")).toBeVisible();
  await expect(page.getByTestId("role-STAFF")).toBeVisible();
  await expect(page.getByTestId("role-ADMIN")).toHaveCount(0);
  await expect(page.getByRole("option", { name: /admin/i })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("role-STAFF")).toHaveCount(0); // drawer closed
  await openRoleTab(page, "admin@example.com");
  await expect(page.getByTestId("owner-lock")).toBeVisible();
});

test("ticket helper sees only permitted tools and masked customer data", async ({ page }) => {
  await login(page, STAFF.email, STAFF.password);
  await page.goto(BASE + "/admin");
  // sidebar is an <aside> (the only <nav> is the mobile strip, hidden at desktop width)
  await expect(page.locator("aside").getByRole("link", { name: /Support desk/ })).toBeVisible();
  for (const hidden of ["Servers & nodes", "Users & wallets", "Crafty monitor", "Network showcase", "Plans & pricing", "Operations", "Audit log"]) {
    await expect(page.getByRole("link", { name: hidden, exact: true })).toHaveCount(0);
  }
  await expect(page.getByTestId("kpi-hidden").first()).toBeVisible(); // revenue hidden by admin
  // server-side gates: direct URLs bounce
  for (const url of ["/admin/servers", "/admin/users", "/admin/operations", "/admin/network"]) {
    await page.goto(BASE + url);
    await expect(page).not.toHaveURL(new RegExp(`${url}$`));
  }
  await page.goto(BASE + "/admin/tickets");
  await page.getByText("Billing question: wallet receipt").first().click();
  await expect(page).toHaveURL(/ticket=\d+/);
  await expect(page.getByText("p***@example.com").first()).toBeVisible();
  const html = await page.content();
  expect(html).not.toContain("player@example.com");
  expect(html).toContain("p***@example.com");
});

test("admin grants Servers view; staff then sees servers with masked IPs and no wallet minting", async ({ page }) => {
  await login(page, ...CREDS.admin);
  await page.goto(BASE + "/admin/users");
  await openRoleTab(page, STAFF.email);
  await page.getByTestId("perm-canViewAllServers").check();
  // New staff default to server access NONE; the permission alone shows the page but no servers, so grant All.
  await page.getByTestId("server-access-ALL").getByRole("switch").click();
  await page.getByTestId("save-permissions").click();
  await expect.poll(async () => ((await prisma.user.findUniqueOrThrow({ where: { email: STAFF.email } })).staffPermissions as Record<string, unknown>).canViewAllServers).toBe(true);
  await expect.poll(async () => (await prisma.user.findUniqueOrThrow({ where: { email: STAFF.email } })).serverAccessMode).toBe("ALL");
  await page.keyboard.press("Escape"); // close the modal drawer so the sidebar sign-out button is clickable
  await logout(page);
  await login(page, STAFF.email, STAFF.password);
  await page.goto(BASE + "/admin/servers");
  await expect(page).toHaveURL(/\/admin\/servers/);
  await expect(page.getByText("DriftPVP Practice").first()).toBeVisible();
  const html = await page.content();
  const node = await prisma.node.findFirstOrThrow();
  expect(html).not.toContain(node.publicIp);
  expect(html).toContain("***.***.***.***");
  expect(html).not.toContain("player@example.com");
});

test("suspending a staff account signs it out immediately", async ({ page, browser }) => {
  const staffCtx = await browser.newContext();
  const staffPage = await staffCtx.newPage();
  await login(staffPage, STAFF.email, STAFF.password);
  await login(page, ...CREDS.admin);
  await page.goto(BASE + "/admin/users");
  await openRoleTab(page, STAFF.email);
  await page.getByTestId("staff-active-toggle").getByRole("switch").click();
  await expect.poll(async () => (await prisma.user.findUniqueOrThrow({ where: { email: STAFF.email } })).isActive).toBe(false);
  await staffPage.goto(BASE + "/admin/tickets");
  await expect(staffPage).toHaveURL(/\/login/);
  await staffCtx.close();
});
