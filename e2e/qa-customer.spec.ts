/**
 * QA Agent 2 — a real player, end to end against the fake Docker / Cloudflare / Stripe / SkipCash harness
 * (scripts/qa-run.sh). Registers, tops up through both gateways, buys "QA Pack", and exercises the server panel.
 */
import fs from "node:fs";
import path from "node:path";
import { test as base, expect, type Page } from "@playwright/test";
import { BASE, prisma } from "./fixtures";
import { test } from "./fixtures";
import { postSkipCashWebhook, postStripeWebhook } from "./harness/webhooks";
import { CF_URL, DOCKER_URL, expectNoOverflow, expectNoOverlap, fakeContainers, fakeRecords, fakeStripeSessions, serverDir, slp, SERVERS_DIR } from "./qa-helpers";

void base;
test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);
test.afterAll(() => prisma.$disconnect());

const PLAYER = { name: "QA Player", email: `qa.player.${Date.now().toString(36)}@driftpvp.test`, password: "QaPlayer-2026!" };
const SLUG = "brother";
const FORBIDDEN_TEXT = /fawran|iban|bank transfer|manual transfer|upload (a |your )?receipt|payment receipt upload/i;

async function money(page: Page): Promise<string> {
  await page.goto(`${BASE}/dashboard/wallet`);
  return (await page.getByText("Account balance").locator("xpath=following-sibling::div[1]").innerText()).trim();
}

async function noManualPayment(page: Page) {
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(FORBIDDEN_TEXT);
  await expect(page.locator('main input[type="file"]')).toHaveCount(0);
}

test.beforeAll(async () => {
  // Same values the admin spec creates by hand (QA Pack, 39 QAR, 3 GB, 2 vCPU, 15 players, 20 GB NVMe), inserted directly so this file is independent.
  // the admin spec may have left its own QA Pack / QA Pack Two behind (shared DB): keep exactly one "QA Pack"
  await prisma.plan.deleteMany({ where: { name: { startsWith: "QA Pack" }, slug: { not: "qa-pack" } } });
  await prisma.plan.upsert({
    where: { slug: "qa-pack" },
    update: { name: "QA Pack", nameAr: "حزمة الجودة", price: 3900, ramGb: 3, cpuCores: 2, maxPlayers: 15, storageGb: 20, active: true },
    create: { slug: "qa-pack", name: "QA Pack", nameAr: "حزمة الجودة", price: 3900, ramGb: 3, cpuCores: 2, maxPlayers: 15, storageGb: 20, active: true, sortOrder: 50 },
  });
  await prisma.customPlanConfig.update({ where: { id: "default" }, data: { packageMode: "PACKAGES_AND_SLIDER" } });
});

test("register a new player through the UI", async ({ page }) => {
  await page.goto(`${BASE}/register`);
  await page.fill("input[name=name]", PLAYER.name);
  await page.fill("input[name=email]", PLAYER.email);
  await page.fill("input[name=password]", PLAYER.password);
  await page.fill("input[name=confirm]", PLAYER.password);
  await page.click('button:has-text("Create account")');
  await page.waitForURL((u) => u.pathname.startsWith("/dashboard"), { timeout: 30_000 });
  expect(await money(page)).toMatch(/^0 QAR$/);
});

test("wallet and Add Funds modal: Stripe + SkipCash only, no manual-transfer text or inputs", async ({ page }) => {
  await loginPlayer(page);
  await page.goto(`${BASE}/dashboard/wallet`);
  await noManualPayment(page);
  await page.getByRole("button", { name: /Add Funds/ }).click();
  const modal = page.getByTestId("topup-modal");
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId("gateway-stripe")).toBeVisible();
  await expect(modal.getByTestId("gateway-skipcash")).toBeVisible();
  await expect(modal.getByTestId("gateway-notice")).toHaveCount(0);
  expect(await modal.innerText()).not.toMatch(FORBIDDEN_TEXT);
  await expect(modal.locator('input[type="file"]')).toHaveCount(0);
});

async function loginPlayer(page: Page) {
  await page.goto(`${BASE}/dashboard`);
  if (new URL(page.url()).pathname.startsWith("/login")) {
    await page.fill("input[name=email]", PLAYER.email);
    await page.fill("input[name=password]", PLAYER.password);
    await page.click('button:has-text("Sign in")');
    await page.waitForURL((u) => u.pathname.startsWith("/dashboard"), { timeout: 20_000 });
  }
}

/** Opens the modal, picks `amount`, pays through `gateway`, returns once the (stubbed) hosted checkout page was requested. */
async function startCheckout(page: Page, gateway: "stripe" | "skipcash", amount: number) {
  await page.route(/^https:\/\/(checkout\.stripe\.test|pay\.skipcash\.test)\//, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>hosted checkout (stub)</body></html>" }));
  await page.goto(`${BASE}/dashboard/wallet`);
  await page.getByRole("button", { name: /Add Funds/ }).click();
  await page.getByTestId("topup-amount").fill(String(amount));
  await page.getByTestId(`pay-${gateway}`).click();
  await page.waitForURL(/checkout\.stripe\.test|pay\.skipcash\.test/);
}

test("Stripe top-up of 100 QAR: pending payment via fake Stripe, signed webhook credits once, replay is idempotent", async ({ page }) => {
  await loginPlayer(page);
  const before = (await fakeStripeSessions()).length;
  await startCheckout(page, "stripe", 100);
  await expect.poll(async () => (await fakeStripeSessions()).length).toBe(before + 1);
  const session = (await fakeStripeSessions()).at(-1)!;
  expect(session.amount).toBe(10_000);
  const user = await prisma.user.findUniqueOrThrow({ where: { email: PLAYER.email } });
  const pending = await prisma.payment.findFirstOrThrow({ where: { providerRef: session.id } });
  expect(pending).toMatchObject({ provider: "STRIPE", status: "PENDING", amount: 10_000, currency: "QAR", userId: user.id });

  const first = await postStripeWebhook(session.id, 10_000);
  expect(first.status).toBe(200);
  expect(first.json).toMatchObject({ result: "credited" });
  const replay = await postStripeWebhook(session.id, 10_000);
  expect(replay.json).toMatchObject({ result: "duplicate" });
  const bad = await postStripeWebhook(session.id, 10_000, { secret: "whsec_wrong" });
  expect(bad.status).toBe(400);

  expect(await prisma.walletTransaction.count({ where: { userId: user.id, reference: `STRIPE:${session.id}` } })).toBe(1);
  expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).walletBalance).toBe(10_000);
  expect(await money(page)).toMatch(/^100(\.00)? QAR$/);
});

test("SkipCash top-up of 50 QAR through the fake gateway", async ({ page }) => {
  await loginPlayer(page);
  await startCheckout(page, "skipcash", 50);
  const user = await prisma.user.findUniqueOrThrow({ where: { email: PLAYER.email } });
  const pay = await expect.poll(() => prisma.payment.findFirst({ where: { userId: user.id, provider: "SKIPCASH" } })).toBeTruthy().then(() => prisma.payment.findFirstOrThrow({ where: { userId: user.id, provider: "SKIPCASH" } }));
  expect(pay).toMatchObject({ status: "PENDING", amount: 5000, currency: "QAR" });
  const res = await postSkipCashWebhook({ paymentId: pay.providerRef, amount: "50.00", userId: user.id, transactionId: pay.id });
  expect(res.status).toBe(200);
  expect(res.json).toMatchObject({ result: "credited" });
  expect(((await postSkipCashWebhook({ paymentId: pay.providerRef, amount: "50.00", userId: user.id })).json as { result: string }).result).toBe("duplicate");
  expect((await postSkipCashWebhook({ paymentId: pay.providerRef, amount: "50.00", userId: user.id, secret: "nope" })).status).toBe(401);
  expect(await money(page)).toMatch(/^150(\.00)? QAR$/);
});

test("printable receipt shows provider, reference, amount and Asia/Qatar date", async ({ page }) => {
  await loginPlayer(page);
  const user = await prisma.user.findUniqueOrThrow({ where: { email: PLAYER.email } });
  const tx = await prisma.walletTransaction.findFirstOrThrow({ where: { userId: user.id, reference: { startsWith: "STRIPE:" } } });
  await page.goto(`${BASE}/dashboard/wallet`);
  await page.locator(`a[href="/dashboard/receipts/${tx.id}"]`).click();
  const receipt = page.getByTestId("receipt");
  await expect(receipt).toBeVisible();
  await expect(page.getByTestId("receipt-provider")).toContainText("Stripe");
  await expect(page.getByTestId("receipt-reference")).toContainText(tx.reference!.replace("STRIPE:", ""));
  await expect(receipt).toContainText(/100(\.00)? QAR/);
  await expect(receipt).toContainText("Asia/Qatar");
  const qatar = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Qatar", month: "short", day: "numeric", year: "numeric" }).format(tx.createdAt);
  const [mon, day, year] = qatar.replace(",", "").split(" ");
  await expect(receipt).toContainText(new RegExp(`${mon}\\w* ${Number(day)}\\w*,? ${year}|${Number(day)} ${mon}\\w* ${year}`));
});

let panelUrl = "";
let serverId = "";
let port = 0;

test("deploy page shows QA Pack at the exact price plus the custom slider; buy it as 'brother'", async ({ page }) => {
  await loginPlayer(page);
  await page.goto(`${BASE}/dashboard/deploy`);
  const pack = page.locator('[data-testid^="package-card-"]', { hasText: "QA Pack" });
  await expect(pack).toBeVisible();
  await expect(pack).toContainText("39 QAR");
  await expect(pack).toContainText("3 GB RAM");
  await expect(pack).toContainText("2 vCPU");
  await expect(pack).toContainText("15");
  await expect(page.getByTestId("ram-slider")).toBeVisible();
  await pack.click();
  await expect(pack).toHaveAttribute("aria-checked", "true");

  await page.getByTestId("server-name").fill("brother");
  await expect(page.getByTestId("server-name-status")).toHaveAttribute("data-state", "ok");
  await page.getByTestId("address-subdomain").click();
  await page.getByTestId("subdomain-input").fill("brother");
  await expect(page.getByTestId("subdomain-status")).toHaveAttribute("data-state", "ok");
  await expect(page.getByTestId("deploy-button")).toHaveAttribute("data-state", "deploy");
  await page.getByTestId("deploy-button").click();
  await page.waitForURL(/\/dashboard\/servers\//, { timeout: 60_000 });
  panelUrl = `${BASE}${new URL(page.url()).pathname}`; // drop ?welcome=1 (it opens the How-to-join modal)
  serverId = new URL(panelUrl).pathname.split("/")[3];
  const row = await prisma.server.findUniqueOrThrow({ where: { id: serverId } });
  port = row.port!;
  expect(row).toMatchObject({ name: "brother", slug: SLUG, subdomain: SLUG, provisioner: "DOCKER", ramGb: 3, maxPlayers: 15 });
  expect(row.vcpuCount ?? row.cpuCores).toBe(2);
  expect(port).toBeGreaterThanOrEqual(25600);
  expect(port).toBeLessThanOrEqual(25699);
});

test.describe("the provisioned server", () => {
  test("files on disk, Docker container, Cloudflare records", async () => {
    const dir = serverDir(SLUG);
    expect(SERVERS_DIR).not.toBe("");
    expect(fs.readdirSync(SERVERS_DIR).filter((f) => !f.startsWith("."))).toContain("customer_brother");
    expect(path.basename(dir)).toBe("customer_brother");
    expect(fs.statSync(dir).isDirectory()).toBe(true);
    expect(fs.readFileSync(path.join(dir, "server.properties"), "utf8")).toMatch(/^max-players=15$/m);

    const c = (await fakeContainers()).find((x) => x.name === "driftpvp_customer_brother");
    expect(c, "fake Docker received driftpvp_customer_brother").toBeTruthy();
    expect(c!.image).toMatch(/^itzg\/minecraft-server/);
    const bind = c!.hostConfig.PortBindings["25565/tcp"][0].HostPort;
    expect(Number(bind)).toBe(port);
    expect(port).toBeGreaterThanOrEqual(25600);
    expect(port).toBeLessThanOrEqual(25699);
    expect(c!.hostConfig.NanoCpus).toBe(2e9);
    expect(c!.hostConfig.Memory).toBe(Math.round(3 * 1.25 * 1024 ** 3)); // 25% off-heap headroom over the 3 GB heap
    expect(c!.hostConfig.Binds).toEqual([`${dir}:/data`]);
    // itzg turns MEMORY=3G into -Xms3G -Xmx3G; the vCPU limit reaches the JVM as -XX:ActiveProcessorCount
    expect(c!.env).toContain("MEMORY=3G");
    expect(c!.env.find((e) => e.startsWith("JVM_XX_OPTS="))).toContain("-XX:ActiveProcessorCount=2");
    expect(c!.running).toBe(true);

    const mine = async () => (await fakeRecords()).filter((r) => r.name.endsWith("brother.driftpvp.fun"));
    await expect.poll(async () => (await mine()).length).toBe(2);
    const recs = await mine();
    const a = recs.find((r) => r.type === "A" && r.name === "brother.driftpvp.fun")!;
    expect(a).toMatchObject({ content: "130.94.60.160", ttl: 60, proxied: false });
    const srv = recs.find((r) => r.type === "SRV" && r.name === "_minecraft._tcp.brother.driftpvp.fun")!;
    expect(srv.data).toMatchObject({ port, target: "brother.driftpvp.fun" });
    expect(srv.ttl).toBe(60);
  });

  test("panel shows domain and IP:port with copy buttons and the DNS badge", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await loginPlayer(page);
    await page.goto(panelUrl);
    const domain = page.getByTestId("header-domain");
    const ip = page.getByTestId("header-ip-port");
    await expect(domain).toContainText("brother.driftpvp.fun");
    await expect(ip).toContainText(`130.94.60.160:${port}`);
    await expect(domain.getByRole("button", { name: "Copy brother.driftpvp.fun" })).toBeVisible();
    await expect(ip.getByRole("button", { name: `Copy 130.94.60.160:${port}` })).toBeVisible();
    await ip.getByRole("button").click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`130.94.60.160:${port}`);
    await expect(page.getByTestId("dns-badge")).toHaveText(/DNS Live|Syncing DNS — use IP:port meanwhile/);
    await expect(page.getByTestId("dns-badge")).toHaveText("DNS Live", { timeout: 20_000 });
  });

  test("the name is locked; the MOTD is still editable; a second customer cannot take 'brother'", async ({ page }) => {
    await loginPlayer(page);
    await page.goto(`${panelUrl}?tool=billing`);
    const locked = page.getByTestId("server-name-locked");
    await expect(locked.locator("input")).toHaveAttribute("readonly", "");
    await expect(locked.locator("input")).toHaveValue("brother");
    // the database itself refuses an identity change (Server_identity_guard trigger), whatever code path tries it
    await expect(prisma.server.update({ where: { id: serverId }, data: { name: "sneaky" } })).rejects.toThrow();
    await expect(prisma.server.update({ where: { id: serverId }, data: { slug: "sneaky" } })).rejects.toThrow();
    expect(fs.existsSync(serverDir("sneaky"))).toBe(false);
    expect(fs.existsSync(serverDir(SLUG))).toBe(true);

    await page.goto(`${panelUrl}?tool=properties`);
    const motd = page.locator("label", { has: page.locator('span.label:text-is("MOTD")') }).locator("input");
    await expect(motd).toBeVisible();
    await motd.fill("QA brother welcomes you");
    await page.getByTestId("sticky-save").click();
    await expect.poll(() => fs.readFileSync(path.join(serverDir(SLUG), "server.properties"), "utf8")).toMatch(/^motd=QA brother welcomes you$/m);
    expect(fs.existsSync(serverDir(SLUG))).toBe(true);
    expect((await prisma.server.findUniqueOrThrow({ where: { id: serverId } })).slug).toBe(SLUG);
  });

  test("a second customer sees 'brother' as taken", async ({ page }) => {
    await page.goto(`${BASE}/login`);
    await page.fill("input[name=email]", "player@example.com");
    await page.fill("input[name=password]", "Player123!");
    await page.click('button:has-text("Sign in")');
    await page.waitForURL((u) => u.pathname.startsWith("/dashboard"));
    await page.goto(`${BASE}/dashboard/deploy`);
    await page.getByTestId("server-name").fill("brother");
    await expect(page.getByTestId("server-name-status")).toHaveAttribute("data-state", "bad");
    await page.getByTestId("address-subdomain").click();
    await page.getByTestId("subdomain-input").fill("brother");
    await expect(page.getByTestId("subdomain-status")).toHaveAttribute("data-state", "bad");
  });

  test("Test connection: TCP, DNS, MOTD and players 0/15; direct Server List Ping reports max 15", async ({ page }) => {
    await loginPlayer(page);
    await page.goto(panelUrl);
    await page.getByTestId("test-connection-button").click();
    const result = page.getByTestId("test-connection-result");
    await expect(result).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("probe-tcp")).toHaveAttribute("data-state", "pass");
    await expect(page.getByTestId("probe-dns")).toHaveAttribute("data-state", "pass");
    await expect(page.getByTestId("probe-motd")).toHaveAttribute("data-state", "pass");
    await expect(page.getByTestId("probe-players")).toContainText("0 / 15");
    const ping = await slp(port);
    expect(ping.max).toBe(15);
    expect(ping.online).toBe(0);
  });

  test("telemetry: CPU %, RAM used / allocated, TPS, disk and players use tabular numerals", async ({ page }) => {
    await loginPlayer(page);
    await page.goto(panelUrl);
    for (const id of ["live-cpu", "live-memory", "live-disk", "live-tps"]) {
      const el = page.getByTestId(id);
      await expect(el).toBeVisible();
      await expect(el).toHaveText(/\d/);
      expect(await el.evaluate((n) => getComputedStyle(n).fontVariantNumeric), id).toContain("tabular-nums");
    }
    await expect(page.getByTestId("live-cpu")).toContainText("%");
    await expect(page.getByTestId("live-memory")).toContainText(/1,\d{3} MB|\d+ \/ 3,072 MB/);
    const players = page.getByTestId("header-players");
    await expect(players).toContainText("0 / 15");
    expect(await players.locator("div.tabular-nums").evaluate((n) => getComputedStyle(n).fontVariantNumeric)).toContain("tabular-nums");
    await expect(page.getByTestId("live-tps")).toContainText("20");
  });

  test("Inventory & Ender Chest editor: edit a slot, save, .dat.bak is written and the item reads back", async ({ page }) => {
    const { buildPlayerRoot } = await import("./make-playerdata");
    const { writeNbt, readNbt } = await import("../src/lib/nbt");
    const { parseSection } = await import("../src/lib/nbt-inventory");
    const uuid = "11111111-2222-4333-8444-555555555555";
    const dir = serverDir(SLUG);
    fs.mkdirSync(path.join(dir, "world", "playerdata"), { recursive: true });
    const dat = path.join(dir, "world", "playerdata", `${uuid}.dat`);
    fs.writeFileSync(dat, writeNbt(buildPlayerRoot(), { gzip: true }));
    fs.writeFileSync(path.join(dir, "usercache.json"), JSON.stringify([{ name: "QaSteve", uuid, expiresOn: "2099-01-01 00:00:00 +0000" }]));

    await loginPlayer(page);
    await page.goto(`${panelUrl}?tool=players`);
    await page.getByRole("button", { name: /Saved/ }).click();
    await page.getByTestId("inspect-inventory-QaSteve").click();
    await expect(page.getByTestId("inventory-editor")).toBeVisible();
    await expect(page.getByTestId("inv-slot-inventory-20")).toBeVisible();
    await page.getByTestId("inv-slot-inventory-20").dispatchEvent("click"); // empty slots are aria-disabled for dragging, but still open the picker
    await page.getByTestId("item-search").fill("diamond_sword");
    await page.getByTestId("item-option-diamond_sword").first().click();
    await page.getByTestId("item-quantity").fill("1");
    await page.getByTestId("give-item").click();
    await expect.poll(() => fs.existsSync(`${dat}.bak`)).toBe(true);
    await expect
      .poll(() => parseSection(readNbt(fs.readFileSync(dat)), "inventory").find((i) => i.slot === 20)?.id ?? null)
      .toBe("minecraft:diamond_sword");
    // the .bak still holds the ORIGINAL file (no item in slot 20)
    expect(parseSection(readNbt(fs.readFileSync(`${dat}.bak`)), "inventory").find((i) => i.slot === 20)).toBeUndefined();
    await expect(page.getByTestId("inv-slot-inventory-20")).toHaveAttribute("aria-label", /diamond sword/i);
  });

  const TABS = ["console", "files", "players", "backups", "billing"] as const;
  const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 1024;
  const tabSel = (page: Page, id: string) => page.locator(`[data-testid="${isMobile(page) ? "tool-tab" : "rail-tab"}-${id}"]`);
  const pill = (page: Page) => page.locator(`[data-testid="${isMobile(page) ? "tool-pill" : "rail-pill"}"]`);
  const centre = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

  async function layoutChecks(page: Page, label: string) {
    await expectNoOverflow(page, label);
    const strip = isMobile(page) ? '[data-testid="tool-tabs"]' : 'nav[aria-label="Server tools"]';
    await expectNoOverlap(page, ['[data-testid="panel-header"]', strip, '[data-testid="tab-pane"] > *:first-child'], label);
  }

  test("tabs Console → Files → Players → Backups → Billing: URL, sliding pill, 150ms pane transition, loading bar", async ({ page }) => {
    await loginPlayer(page);
    await page.goto(`${panelUrl}?tool=console`);
    await expect(pill(page)).toBeVisible();
    await layoutChecks(page, "console");
    // record whether the slim loading bar was ever switched on during a transition
    await page.evaluate(() => {
      const w = window as unknown as { __barSeen: boolean };
      w.__barSeen = false;
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="route-bar"]')?.getAttribute("data-active") === "true") w.__barSeen = true;
      }).observe(document.body, { attributes: true, subtree: true, attributeFilter: ["data-active"] });
    });
    // pill position in the strip's own coordinates (the mobile strip also scrolls under it)
    const pillX = () =>
      pill(page).evaluate((n) => {
        const m = /translate3d\(([-\d.]+)px,\s*([-\d.]+)px/.exec((n as HTMLElement).style.transform);
        return m ? Number(m[1]) + Number(m[2]) : NaN; // horizontal strip moves x, the vertical desktop rail moves y
      });
    let prevX = await pillX();
    for (const id of TABS.slice(1)) {
      await tabSel(page, id).click();
      await expect(page).toHaveURL(new RegExp(`tool=${id}`));
      await expect(tabSel(page, id)).toHaveAttribute("data-pill-active", "true");
      // the pill slides to the new tab: it ends up centred on the active tab, away from where it was
      await expect
        .poll(async () => {
          const p = centre((await pill(page).boundingBox())!);
          const t = centre((await tabSel(page, id).boundingBox())!);
          return Math.abs(p.x - t.x) < 3 && Math.abs(p.y - t.y) < 3;
        }, { message: `pill reaches ${id}` })
        .toBe(true);
      const nowX = await pillX();
      expect(Math.abs(nowX - prevX), `pill moved for ${id}`).toBeGreaterThan(2);
      prevX = nowX;
      // content pane: directional 150 ms animation
      const pane = page.getByTestId("tab-pane");
      await expect(pane).toHaveAttribute("data-dir", "1");
      const css = await pane.evaluate((n) => ({ d: getComputedStyle(n).animationDuration, name: getComputedStyle(n).animationName }));
      expect(css.d).toBe("0.15s");
      expect(css.name).not.toBe("none");
      expect(await pill(page).evaluate((n) => getComputedStyle(n).transitionDuration)).toMatch(/0\.22s/);
      await layoutChecks(page, id);
      if (isMobile(page)) {
        const strip = (await page.getByTestId("tool-tabs").locator("[role=tablist]").boundingBox())!;
        await expect
          .poll(async () => {
            const b = (await tabSel(page, id).boundingBox())!;
            return b.x >= strip.x - 1 && b.x + b.width <= strip.x + strip.width + 1;
          })
          .toBe(true);
      }
    }
    // loading bar: present in the DOM with its animated child; switched on during transitions when they are slow enough to see
    const bar = page.getByTestId("route-bar");
    await expect(bar).toHaveCount(1);
    await expect(bar.locator("> i")).toHaveCount(1);
    expect(await bar.locator("> i").evaluate((n) => getComputedStyle(n).animationName)).toBe("route-bar");
    const seen = await page.evaluate(() => (window as unknown as { __barSeen: boolean }).__barSeen);
    test.info().annotations.push({ type: "route-bar-seen-active", description: String(seen) });
    // and back (reverse direction)
    await tabSel(page, "console").click();
    await expect(page.getByTestId("tab-pane")).toHaveAttribute("data-dir", "-1");
  });

  test("mobile: tab strip scrolls horizontally with the active tab in view; no page overflow", async ({ page }) => {
    test.skip(!isMobile(page), "mobile project only");
    await loginPlayer(page);
    await page.goto(`${panelUrl}?tool=console`);
    await expect(pill(page)).toBeVisible(); // the pill is measured after hydration: the tabs are interactive from here on
    const list = page.getByTestId("tool-tabs").locator("[role=tablist]");
    const m = await list.evaluate((n) => ({ sw: n.scrollWidth, cw: n.clientWidth, ox: getComputedStyle(n).overflowX }));
    expect(m.sw).toBeGreaterThan(m.cw);
    expect(m.ox).toBe("auto");
    await tabSel(page, "billing").click();
    await expect.poll(() => list.evaluate((n) => n.scrollLeft)).toBeGreaterThan(0);
    await expectNoOverflow(page);
  });

  test("reduced motion: no pane animation and no pill transition", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await loginPlayer(page);
    await page.goto(`${panelUrl}?tool=console`);
    await tabSel(page, "files").click();
    await expect(page).toHaveURL(/tool=files/);
    const pane = page.getByTestId("tab-pane");
    await expect(pane).toHaveAttribute("data-dir", "1");
    expect(await pane.evaluate((n) => getComputedStyle(n).animationName)).toBe("none");
    expect(await pill(page).evaluate((n) => getComputedStyle(n).transitionDuration)).toBe("0s");
    expect(await page.getByTestId("route-bar").locator("> i").evaluate((n) => getComputedStyle(n).animationName)).toBe("none");
    await layoutChecks(page, "files (reduced motion)");
  });
});

