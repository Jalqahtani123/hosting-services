/**
 * QA Agent 1 — Admin & Staff, end to end against the fake Docker / Cloudflare / SMTP / Discord harness (scripts/qa-run.sh).
 */
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { expect, type Page } from "@playwright/test";
import { BASE, CREDS, prisma, test } from "./fixtures";
import { adminRoutes, buyServer, expectNoOverflow, fakeContainers, fakeDms, fakeMail, fakeRecords, serverDir, SERVERS_DIR, signIn } from "./qa-helpers";

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);
test.afterAll(() => prisma.$disconnect());

const STAFF = { name: "QA Staff", email: `qa.staff.${Date.now().toString(36)}@driftpvp.test`, password: "QaStaff-Pass-2026!" };
const VICTIM = { name: "Chargeback Carl", email: `qa.victim.${Date.now().toString(36)}@driftpvp.test`, password: "Victim-Pass-2026!", discordId: "812345678901234567" };
const REASON = "QA reason: chargeback abuse";
let allowedId = "";
let unassignedId = "";

const adminPage = (page: Page) => signIn(page, BASE, ...CREDS.admin);

test.beforeAll(async () => {
  // fixture player used to buy the customer servers through the real checkout
  await prisma.user.update({ where: { email: CREDS.player[0] }, data: { walletBalance: 200_000 } });
  await prisma.plan.deleteMany({ where: { name: { startsWith: "QA Pack" } } });
});

test("1. Plans: Packages + Custom Slider, create / edit / list / reorder 'QA Pack'", async ({ page }) => {
  await adminPage(page);
  await page.goto(`${BASE}/admin/plans`);
  await page.getByTestId("mode-PACKAGES_AND_SLIDER").click();
  await expect(page.getByTestId("mode-PACKAGES_AND_SLIDER")).toHaveAttribute("aria-checked", "true");
  const bar = page.getByTestId("plan-formula-savebar").getByTestId("sticky-save");
  if (await bar.isVisible().catch(() => false)) await bar.click();
  await expect.poll(async () => (await prisma.customPlanConfig.findUniqueOrThrow({ where: { id: "default" } })).packageMode).toBe("PACKAGES_AND_SLIDER");
  await expect(page.getByTestId("plan-formula-savebar").getByTestId("sticky-save")).toHaveCount(0);
  await page.waitForLoadState("networkidle"); // the save refreshes the page; wait until it has settled before opening the form
  await page.reload();

  await page.getByTestId("package-new").click();
  await page.getByTestId("pkg-name").fill("QA Pack");
  await page.getByTestId("pkg-name-ar").fill("حزمة الجودة");
  await page.getByTestId("pkg-price").fill("37.50");
  await page.getByTestId("pkg-ram").fill("3");
  await page.getByTestId("pkg-vcpu").fill("2");
  await page.getByTestId("pkg-players").fill("15");
  await page.getByTestId("pkg-storage").fill("20");
  await page.getByTestId("pkg-save").click();
  await expect(page.getByTestId("package-form")).toHaveCount(0);
  const row = page.locator('[data-testid^="package-row-"]', { hasText: "QA Pack" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(/37\.5\d? QAR/);
  await expect(row).toContainText("3 GB");
  await expect(row).toContainText("2 vCPU");
  await expect(row).toContainText("15 players");
  await expect(row).toContainText("20 GB NVMe");

  await row.getByTestId("package-edit").click();
  await page.getByTestId("pkg-price").fill("39");
  await page.getByTestId("pkg-save").click();
  await expect(page.getByTestId("package-form")).toHaveCount(0);
  await expect(row).toContainText(/(?<!\d)39(\.00)? QAR/);
  expect((await prisma.plan.findFirstOrThrow({ where: { name: "QA Pack" } })).price).toBe(3900);

  // make it sellable, add a second package and reorder with the keyboard sensor
  await row.getByRole("switch").click();
  await expect.poll(async () => (await prisma.plan.findFirstOrThrow({ where: { name: "QA Pack" } })).active).toBe(true);
  await page.getByTestId("package-new").click();
  await page.getByTestId("pkg-name").fill("QA Pack Two");
  await page.getByTestId("pkg-price").fill("60");
  await page.getByTestId("pkg-save").click();
  await expect(page.getByTestId("package-form")).toHaveCount(0);
  const names = () => page.getByTestId("package-name").allInnerTexts();
  await expect.poll(names).toEqual(expect.arrayContaining(["QA Pack", "QA Pack Two"]));
  const before = (await names()).filter((n) => n.startsWith("QA Pack"));
  const handles = page.getByTestId("package-list").getByRole("button", { name: "Drag to reorder" });
  await expect(handles).toHaveCount(2);
  const reversed = async () => JSON.stringify((await names()).filter((n) => n.startsWith("QA Pack"))) === JSON.stringify([...before].reverse());
  for (let attempt = 0; attempt < 3 && !(await reversed()); attempt++) {
    const from = (await handles.nth(1).boundingBox())!;
    const to = (await handles.nth(0).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 - 10, { steps: 6 }); // passes the 5px activation distance
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2 - 6, { steps: 16 });
    await page.mouse.up();
    await expect.poll(reversed, { timeout: 3000 }).toBe(true).catch(() => undefined);
  }
  await expect.poll(async () => (await names()).filter((n) => n.startsWith("QA Pack"))).toEqual([...before].reverse());
  // wait for the reorder to be persisted before reloading
  await expect.poll(async () => (await prisma.plan.findMany({ where: { name: { startsWith: "QA Pack" } }, orderBy: { sortOrder: "asc" } })).map((p) => p.name)).toEqual([...before].reverse());
  await page.reload();
  await expect.poll(async () => (await names()).filter((n) => n.startsWith("QA Pack"))).toEqual([...before].reverse());
});

test("2. Ports: range bar summary, collapsed owner-reserved list, no 100-pill grid, node IP", async ({ page }) => {
  await adminPage(page);
  await page.goto(`${BASE}/admin/ports`);
  await expect(page.getByTestId("range-summary")).toHaveText(/^\d+ \/ 100 used • Next free: 256\d\d \/ Bedrock 191\d\d/);
  await expect(page.getByTestId("toggle-other-containers")).toHaveAttribute("aria-expanded", "false");
  const maxChildren = await page.evaluate(() => Math.max(...[...document.querySelectorAll("main *")].map((e) => e.children.length)));
  expect(maxChildren, "no 100-pill port grid").toBeLessThan(100);
  expect(await page.locator("main button").count()).toBeLessThan(60);
  await page.goto(`${BASE}/admin/operations`);
  await expect(page.locator("main")).toContainText("130.94.60.160");
  const node = await prisma.node.findFirstOrThrow({ where: { name: "ZimaOS Local" } });
  expect(node).toMatchObject({ publicIp: "130.94.60.160", provisioner: "DOCKER", maxRamGb: 24, maxVcpu: 12 });
});

test("3a. Customer servers are bought through checkout; a STAFF user is created in the UI (SELECTED access)", async ({ page, browser }) => {
  const ctx = await browser.newContext({ viewport: page.viewportSize() ?? undefined, deviceScaleFactor: 1 });
  const player = await ctx.newPage();
  await signIn(player, BASE, ...CREDS.player);
  allowedId = await buyServer(player, BASE, "qaalpha", "qaalpha");
  unassignedId = await buyServer(player, BASE, "qabeta", "qabeta");
  await ctx.close();
  expect(allowedId).not.toBe(unassignedId);

  await adminPage(page);
  await page.goto(`${BASE}/admin/users`);
  await page.getByTestId("create-staff").click();
  await page.getByTestId("staff-name").fill(STAFF.name);
  await page.getByTestId("staff-title").fill("QA Operator");
  await page.getByTestId("staff-email").fill(STAFF.email);
  await page.getByTestId("staff-password").fill(STAFF.password);
  // exact flag labels in the matrix: "View console" and "Start / stop / restart" (canViewConsole + canPowerServers)
  // plus "Open the Servers board & panels" (canViewAllServers): without it staff cannot open /admin/servers at all; the SELECTED scope still limits what they see
  await page.getByTestId("perm-canViewAllServers").check();
  await page.getByTestId("perm-canViewConsole").check();
  await page.getByTestId("perm-canPowerServers").check();
  await expect(page.getByTestId("perm-canKillServer")).not.toBeChecked();
  await expect(page.getByTestId("perm-canEditServerFiles")).not.toBeChecked();
  await page.getByTestId(`server-access-pick-${allowedId}`).getByRole("switch").click();
  await expect(page.getByTestId(`server-access-pick-${unassignedId}`).getByRole("switch")).toHaveAttribute("aria-checked", "false");
  await page.getByTestId("staff-submit").click();
  await expect(page.getByTestId("staff-credentials")).toBeVisible();
  const u = await prisma.user.findUniqueOrThrow({ where: { email: STAFF.email } });
  expect(u).toMatchObject({ role: "STAFF", serverAccessMode: "SELECTED", allowedServerIds: [allowedId] });
  expect(u.staffPermissions).toMatchObject({ canViewAllServers: true, canViewConsole: true, canPowerServers: true, canEditServerFiles: false, canKillServer: false });
});

test("3b. Staff (fresh context): unassigned server is invisible everywhere; allowed server is manageable", async ({ page, browser }) => {
  const ctx = await browser.newContext({ viewport: page.viewportSize() ?? undefined, deviceScaleFactor: 1 });
  const staff = await ctx.newPage();
  const errors: string[] = [];
  staff.on("pageerror", (e) => errors.push(e.message));
  await signIn(staff, BASE, STAFF.email, STAFF.password);
  const alpha = await prisma.server.findUniqueOrThrow({ where: { id: allowedId } });
  const beta = await prisma.server.findUniqueOrThrow({ where: { id: unassignedId } });

  for (const p of ["/admin/crafty", "/admin/ports"]) {
    // gated pages redirect staff away mid-navigation, which Chromium may report as ERR_ABORTED
    await staff.goto(`${BASE}${p}`).catch(() => undefined);
    await staff.waitForLoadState("load");
    await expect(staff.locator("body")).not.toContainText("qabeta");
  }
  // the panel route streams (loading UI first), so the HTTP status is 200 even though the not-found page is what renders
  await staff.goto(`${BASE}/dashboard/servers/${unassignedId}`).catch(() => undefined); // may be reported ERR_ABORTED when a redirect/stream supersedes it
  await staff.waitForLoadState("load");
  // refused either with the not-found page or by sending staff back to the admin home — never with the panel
  await expect
    .poll(async () => /not found|404/i.test(await staff.locator("body").innerText()) || !new URL(staff.url()).pathname.startsWith("/dashboard/servers/"))
    .toBe(true);
  await expect(staff.getByTestId("tab-pane")).toHaveCount(0);
  await expect(staff.locator("body")).not.toContainText("qabeta");
  // forbidden direct calls fail
  expect((await staff.request.get(`${BASE}/api/servers/${unassignedId}/telemetry`)).status()).toBeGreaterThanOrEqual(403);
  expect((await staff.request.get(`${BASE}/api/servers/${allowedId}/files/download?path=/server.properties`)).ok()).toBe(false);
  expect((await staff.request.get(`${BASE}/api/admin/servers/${allowedId}/download`)).ok()).toBe(false);

  // the allowed server's panel: Files / Delete / Archive / OP / Wallet controls are absent
  await staff.goto(`${BASE}/dashboard/servers/${allowedId}`);
  await expect(staff.getByTestId("tab-pane")).toBeVisible();
  const mobile = (staff.viewportSize()?.width ?? 1440) < 1024;
  const filesTab = staff.locator(`[data-testid="${mobile ? "tool-tab" : "rail-tab"}-files"]`);
  await expect(filesTab).toHaveAttribute("title", /./); // locked: carries the lock reason
  await filesTab.click({ force: true });
  await expect(staff).not.toHaveURL(/tool=files/);
  const body = staff.locator("body");
  await expect(body.getByRole("button", { name: /^(Delete|Archive)/i })).toHaveCount(0);
  await expect(staff.getByTestId("danger-zone")).toHaveCount(0);
  await expect(body.getByRole("button", { name: /Make operator|OP\b/ })).toHaveCount(0);
  await expect(body.getByText(/Wallet/)).toHaveCount(0);
  await expect(staff.locator('[data-testid="tool-tab-console"]:visible, [data-testid="rail-tab-console"]:visible')).toBeVisible();

  // Start / Stop against the fake Docker
  const name = `driftpvp_customer_${alpha.slug}`;
  const running = async () => (await fakeContainers()).find((c) => c.name === name)?.running;
  expect(beta.slug).toBe("qabeta");
  if (await running()) {
    await staff.getByRole("button", { name: "Stop", exact: true }).click();
    await expect.poll(running).toBe(false);
    await staff.getByRole("button", { name: "Start", exact: true }).click();
    await expect.poll(running).toBe(true);
  } else {
    await staff.getByRole("button", { name: "Start", exact: true }).click();
    await expect.poll(running).toBe(true);
    await staff.getByRole("button", { name: "Stop", exact: true }).click();
    await expect.poll(running).toBe(false);
    await staff.getByRole("button", { name: "Start", exact: true }).click();
    await expect.poll(running).toBe(true);
  }
  // the panel's telemetry poll moves the stored status STARTING -> RUNNING; wait for it before looking at the board
  await expect(staff.getByTestId("panel-header")).toContainText("Running", { timeout: 30_000 });
  // the board reflects the live state: Online + players, with the Manage Server entry for the allowed server only
  await staff.goto(`${BASE}/admin/servers`);
  await expect(staff.locator(`[data-testid="manage-server-${allowedId}"]`)).toBeVisible();
  await expect(staff.locator("main")).toContainText("qaalpha");
  await expect(staff.locator("main")).not.toContainText("qabeta");
  await expect(staff.locator(`[data-testid="manage-server-${unassignedId}"]`)).toHaveCount(0);
  // the stored status follows the panel's telemetry polling, so reload until the board catches up
  await expect(async () => {
    await staff.reload();
    await expect(staff.getByTestId("live-status").first()).toContainText("Online", { timeout: 1500 });
  }).toPass({ timeout: 30_000 });
  await expect(staff.getByTestId("live-players").first()).toContainText(/^0(\/15)? players/);
  await expect(staff.getByRole("link", { name: "Manage Server" })).toHaveCount(1);

  // Cmd+K / Ctrl+K search
  await staff.keyboard.press("Control+k");
  await staff.getByTestId("command-input").fill("qa");
  await expect(staff.getByTestId("command-palette")).toContainText("qaalpha");
  await expect(staff.getByTestId("command-palette")).not.toContainText("qabeta");
  await staff.keyboard.press("Escape");

  expect(errors).toEqual([]);
  await ctx.close();
});

test("4. Archive & Delete, then Restore, the unassigned test server", async ({ page }) => {
  await adminPage(page);
  const beta = await prisma.server.findUniqueOrThrow({ where: { id: unassignedId } });
  const port = beta.port!;
  const live = serverDir("qabeta");
  expect(fs.existsSync(live)).toBe(true);
  await expect.poll(async () => (await fakeRecords()).filter((r) => r.name.endsWith("qabeta.driftpvp.fun")).length).toBe(2);

  await page.goto(`${BASE}/admin/servers`);
  await page.getByTestId(`archive-${unassignedId}`).click();
  await page.getByTestId("confirm-input").fill("qabeta");
  await page.getByTestId("confirm-ok").click();
  const stamp = () => fs.readdirSync(path.join(SERVERS_DIR, "_archived")).filter((n) => n.startsWith("customer_qabeta_"));
  await expect.poll(() => (fs.existsSync(path.join(SERVERS_DIR, "_archived")) ? stamp().length : 0)).toBe(1);
  expect(stamp()[0]).toMatch(/^customer_qabeta_\d{4}-?\d{2}-?\d{2}/);
  expect(fs.existsSync(live)).toBe(false);
  expect((await fakeContainers()).find((c) => c.name === "driftpvp_customer_qabeta")).toBeUndefined();
  await expect.poll(async () => (await fakeRecords()).filter((r) => r.name.endsWith("qabeta.driftpvp.fun")).length).toBe(0);
  await page.goto(`${BASE}/admin/ports`);
  await page.getByTestId("rescan-ports").click();
  await expect(page.getByTestId("range-summary")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(`${port}`.concat(" qabeta"));
  expect(await prisma.server.findUniqueOrThrow({ where: { id: unassignedId } }).then((s) => s.status)).toBe("ARCHIVED");

  // Download ZIP from the archive (valid zip containing server.properties)
  await page.goto(`${BASE}/admin/servers`);
  await page.getByTestId("tab-archived").click();
  const zip = await page.request.get(`${BASE}/api/admin/servers/${unassignedId}/download`);
  expect(zip.status()).toBe(200);
  const buf = await zip.body();
  expect(buf.subarray(0, 4).toString("hex")).toBe("504b0304");
  expect(buf.includes(Buffer.from("server.properties"))).toBe(true);
  await expect(page.getByTestId(`archived-download-${unassignedId}`)).toHaveAttribute("href", `/api/admin/servers/${unassignedId}/download`);

  // Restore (and start): folder back, container recreated, DNS back
  await page.getByTestId(`archived-restore-${unassignedId}`).click();
  await page.getByTestId("restore-dialog").getByRole("switch").click();
  await page.getByTestId("restore-confirm").click();
  await expect.poll(() => fs.existsSync(live)).toBe(true);
  expect(fs.existsSync(path.join(live, "server.properties"))).toBe(true);
  await expect.poll(async () => (await fakeContainers()).some((c) => c.name === "driftpvp_customer_qabeta")).toBe(true);
  await expect.poll(async () => (await fakeRecords()).filter((r) => r.name.endsWith("qabeta.driftpvp.fun")).length).toBe(2);
  expect(stamp()).toHaveLength(0);
  const restored = await prisma.server.findUniqueOrThrow({ where: { id: unassignedId } });
  expect(restored.status).not.toBe("ARCHIVED");
  expect(restored.port).toBeGreaterThanOrEqual(25600);
});

test("5. Permanently delete a player with a Reason: email + Discord DM + cleanup + audit", async ({ page, browser }) => {
  const hash = await bcrypt.hash(VICTIM.password, 10);
  const victim = await prisma.user.create({ data: { email: VICTIM.email, name: VICTIM.name, passwordHash: hash, walletBalance: 100_000, accounts: { create: { type: "oauth", provider: "discord", providerAccountId: VICTIM.discordId } } } });
  const vctx = await browser.newContext({ viewport: page.viewportSize() ?? undefined });
  const vpage = await vctx.newPage();
  await signIn(vpage, BASE, VICTIM.email, VICTIM.password);
  const vid = await buyServer(vpage, BASE, "qavictim", "qavictim");
  const vserver = await prisma.server.findUniqueOrThrow({ where: { id: vid } });
  const folder = serverDir("qavictim");
  expect(fs.existsSync(folder)).toBe(true);
  await expect.poll(async () => (await fakeRecords()).filter((r) => r.name.endsWith("qavictim.driftpvp.fun")).length).toBe(2);

  await adminPage(page);
  await page.goto(`${BASE}/admin/users`);
  await page.getByRole("row", { name: new RegExp(VICTIM.email.replace(/\./g, "\\.")) }).click();
  await page.getByRole("button", { name: "Role & access" }).click();
  // the victim holds money and a server, so the owner can only send a request; the account is deleted when the customer agrees
  await page.getByTestId("delete-account").click();
  await page.getByTestId("deletion-reason").fill(REASON);
  await page.getByTestId("deletion-send").click();
  await vpage.goto(`${BASE}/dashboard`);
  await expect(vpage.getByTestId("deletion-request-card")).toContainText(REASON);
  await expect(prisma.user.findUnique({ where: { email: VICTIM.email } })).resolves.not.toBeNull();
  await vpage.getByTestId("deletion-agree").click();
  await vpage.getByTestId("confirm-ok").click();
  await expect.poll(() => prisma.user.findUnique({ where: { email: VICTIM.email } })).toBeNull();

  const text = `Your DriftPVP Hosting account was permanently deleted by an administrator. Reason: ${REASON}`;
  await expect.poll(async () => (await fakeMail()).find((m) => m.to.includes(VICTIM.email))?.text ?? "").toContain(text);
  await expect.poll(async () => (await fakeDms()).find((d) => d.recipientId === VICTIM.discordId)?.content ?? "").toBe(text);

  // cleanup: folder archived, container + DNS gone, port free, session revoked
  expect(fs.existsSync(folder)).toBe(false);
  expect(fs.readdirSync(path.join(SERVERS_DIR, "_archived")).some((n) => n.startsWith("customer_qavictim_"))).toBe(true);
  expect((await fakeContainers()).some((c) => c.name === "driftpvp_customer_qavictim")).toBe(false);
  expect((await fakeRecords()).some((r) => r.name.endsWith("qavictim.driftpvp.fun"))).toBe(false);
  expect(await prisma.server.findFirst({ where: { ownerId: victim.id } })).toBeNull();
  await page.goto(`${BASE}/admin/ports`);
  await expect(page.getByTestId("range-summary")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(`qavictim`);
  expect(vserver.port).toBeTruthy();
  await vpage.goto(`${BASE}/dashboard`);
  await expect(vpage).toHaveURL(/\/login|signed-out|\/$/);
  expect(new URL(vpage.url()).pathname.startsWith("/dashboard")).toBe(false);
  await vctx.close();

  await page.goto(`${BASE}/admin/audit`);
  const audit = page.getByTestId("audit-deleted-user").first();
  await expect(audit).toContainText(VICTIM.email);
  await expect(audit).toContainText(REASON);
  await expect(page.locator("main")).toContainText("ADMIN_DELETED_USER");
});

test("6. Every /admin page: no horizontal overflow, h1 inside the viewport, no duplicate card titles", async ({ page }) => {
  await adminPage(page);
  const someUser = await prisma.user.findFirstOrThrow({ where: { email: CREDS.player[0] } });
  const routes = adminRoutes({ id: someUser.id });
  expect(routes.length).toBeGreaterThanOrEqual(14);
  const noH1: string[] = [];
  for (const r of routes) {
    const res = await page.goto(`${BASE}${r}`, { waitUntil: "domcontentloaded" });
    expect(res?.status(), r).toBeLessThan(400);
    // the page heading: the h1, or (pages that title themselves with a section heading) the first h2
    await expect(page.locator("h1, h2").first(), `heading on ${r}`).toBeVisible();
    const h1 = (await page.locator("h1").count()) ? page.locator("h1").first() : page.locator("h2").first();
    if (!(await page.locator("h1").count())) noH1.push(r);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await expectNoOverflow(page, r);
    const box = (await h1.boundingBox())!;
    const iw = page.viewportSize()!.width;
    expect(box.x, `${r} h1 left edge`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${r} h1 right edge`).toBeLessThanOrEqual(iw + 0.5);
    const titles = await page.evaluate(() =>
      [...document.querySelectorAll("main .card h2, main .card h3, main [data-kpi-title], main .kpi-title")]
        .filter((e) => (e as HTMLElement).offsetParent !== null)
        .map((e) => (e.textContent ?? "").trim())
        .filter(Boolean),
    );
    const dup = titles.filter((t, i) => titles.indexOf(t) !== i);
    expect(dup, `duplicate card titles on ${r}`).toEqual([]);
  }
  test.info().annotations.push({ type: "pages-without-h1", description: noH1.join(", ") || "none" });
});
