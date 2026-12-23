/**
 * Headless smoke test for the public interactive demo at /demo (no login, no seed: the page only reads `?tab=` and the
 * `lang` cookie and the whole sandbox runs in the browser). The root layout calls getSettings() (Prisma
 * siteSettings.findUnique, which creates a default row), so the app needs a reachable DATABASE_URL with migrations applied
 * (`npx prisma migrate deploy`); no seed is needed. ./fixtures imports PrismaClient but this spec runs no query.
 *
 * How to run (against a production build; e2e/ is outside vitest's include, so `npm test` never runs this file):
 *   npm run build
 *   cp -r .next/static .next/standalone/.next/static && cp -r public .next/standalone/   # standalone does not ship them
 *   DATABASE_URL=... PORT=3080 node .next/standalone/server.js   # 3080 is the default BASE in e2e/fixtures.ts
 *   E2E_BASE_URL=http://localhost:3080 npx playwright test -c e2e/playwright.config.ts e2e/demo-smoke.spec.ts
 * (alternatively `npx next start -p 3080` serves static assets without the copy). E2E_BASE_URL points straight at the app,
 * not at the host proxy. The config's webServer also starts e2e/host-proxy.mjs on :8899 (needs openssl; unused by this spec;
 * set E2E_PROXY_PORT to move it). Picked up by the 'default' project (viewport 1440x900). The mobile block overrides the
 * viewport/touch options itself.
 *
 * Any browser console error or uncaught page error fails a test (auto fixture in ./fixtures).
 *
 * Native OS file drag-and-drop cannot be driven in headless Chromium, so drops are synthetic DragEvents carrying a
 * DataTransfer built in the page. The picker path uses setInputFiles on the sr-only <input type=file>.
 */
import type { Page } from "@playwright/test";
import { BASE, expect, test } from "./fixtures";

/** The tab ids are the real panel's tool ids (a Paper server's tool list, in rail order). */
const TABS = ["console", "files", "versions", "world", "properties", "motd", "players", "icon", "resourcepack", "plugins", "bedrock", "backups", "java", "profiler", "mctools", "schedules", "users", "activity", "billing"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL_EN: Record<Tab, string> = {
  console: "Console",
  files: "Files",
  versions: "Versions",
  world: "World Manager",
  properties: "Properties",
  motd: "MOTD Studio",
  players: "Player Manager",
  icon: "Server Icon",
  resourcepack: "Resource Pack",
  plugins: "Plugins",
  bedrock: "Enable Bedrock / PE",
  backups: "Backups",
  java: "Java Runtime",
  profiler: "Lag Profiler",
  mctools: "Minecraft Tools",
  schedules: "Schedules",
  users: "Sub-users",
  activity: "Activity",
  billing: "Billing & Domain",
};
const TAB_LABEL_AR: Record<Tab, string> = {
  console: "الكونسول",
  files: "الملفات",
  versions: "الإصدارات",
  world: "إدارة العالم",
  properties: "الخصائص",
  motd: "استوديو MOTD",
  players: "إدارة اللاعبين",
  icon: "أيقونة السيرفر",
  resourcepack: "حزمة الموارد",
  plugins: "الإضافات",
  bedrock: "تفعيل Bedrock / PE",
  backups: "النسخ الاحتياطية",
  java: "بيئة Java",
  profiler: "محلل التأخر",
  mctools: "أدوات ماينكرافت",
  schedules: "الجداول",
  users: "المستخدمون الفرعيون",
  activity: "النشاط",
  billing: "الفوترة والنطاق",
};
/** Namespaces of the demo i18n keys: if one of these shows up as visible text, a translation is missing. */
const RAW_KEY = /\bdemo\.(tab|banner|files|fm|ro|d|group|rail|sandbox|sum|pack|doc|dx|nether|rs|motd|meter|btn|con|status|hdr|reset|deploy|copy|kind|addon|color|fmt|chart)\b/i;

test.use({ serviceWorkers: "block" });

/**
 * The tab buttons exist twice: the desktop rail (lg and up, ids demo-tab-<id>) and the phone strip (below lg, ids
 * demo-tab-m-<id>). Only one set is displayed at a time, so tests address "the visible tab".
 */
const tabBtn = (page: Page, id: Tab) => page.locator(`[data-demo-tab="${id}"]:visible`);

async function openDemo(page: Page, query = "") {
  await page.goto(`${BASE}/demo${query}`);
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  // The banner is in the SSR HTML: wait until React attached its props to the tab buttons, or early clicks/taps are lost.
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-demo-tab="console"]');
    return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
  });
}

async function useArabic(page: Page) {
  await page.context().addCookies([{ name: "lang", value: "ar", url: BASE }]);
}

/** Dispatches real DragEvents (with a DataTransfer holding one File) on the element with this test id. Returns, per event, whether the app called preventDefault (so the browser would not navigate to / download the file). */
async function dragFile(page: Page, testId: string, file: { name: string; size: number; type?: string }, events: ("dragenter" | "dragover" | "dragleave" | "drop")[]) {
  return page.evaluate(
    ({ testId, file, events }) => {
      const el = document.querySelector(`[data-testid="${testId}"]`);
      if (!el) throw new Error(`no element ${testId}`);
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(file.size)], file.name, { type: file.type ?? "" }));
      return events.map((type) => !el.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true })));
    },
    { testId, file, events },
  );
}

/** Records every request that is not a plain GET (server action / API call). Start after the page settled. */
function watchWrites(page: Page) {
  const seen: string[] = [];
  page.on("request", (r) => {
    const h = r.headers();
    if (r.method() !== "GET" || h["next-action"] || new URL(r.url()).pathname.startsWith("/api/")) seen.push(`${r.method()} ${r.url()}`);
  });
  return seen;
}

test("desktop EN: loads with the banner and the rail layout, no console errors, and all 19 tabs switch", async ({ page }) => {
  await openDemo(page);
  await expect(page.getByTestId("demo-banner-note")).toContainText(/never saved to a real server/i);
  await expect(page.getByTestId("demo-status")).toHaveText("Running");
  for (const id of ["cpu", "ram", "tps", "players", "disk", "uptime"]) await expect(page.getByTestId(`demo-${id}`)).toBeVisible();
  await expect(page.getByTestId("demo-tps")).toContainText(/TPS[\s\S]*(19\.[5-9]|20\.0)/);
  // same layout as the real panel: sticky left rail with SERVER / MANAGEMENT groups, no phone strip on desktop
  await expect(page.getByTestId("demo-rail")).toBeVisible();
  await expect(page.getByTestId("tool-tabs")).toBeHidden();
  await expect(page.getByTestId("demo-rail").getByRole("tab")).toHaveCount(TABS.length);
  await expect(page.getByTestId("demo-rail").getByText("Server", { exact: true })).toBeVisible();
  await expect(page.getByTestId("demo-rail").getByText("Management", { exact: true })).toBeVisible();

  for (const id of TABS) {
    const tab = tabBtn(page, id);
    await expect(tab).toContainText(TAB_LABEL_EN[id]);
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(`#demo-panel-${id}`)).toBeVisible();
    await expect(page.locator('[role="tabpanel"]:visible[id^="demo-panel-"]')).toHaveCount(1);
    expect(await page.locator("body").innerText(), `raw i18n key on ${id}`).not.toMatch(RAW_KEY);
  }
});

test("desktop EN: Start, Restart and Stop are visible but disabled and explained; the page makes no write request", async ({ page }) => {
  await openDemo(page);
  const writes = watchWrites(page);
  for (const id of ["start", "restart", "stop"]) {
    const btn = page.getByTestId(`demo-power-${id}`);
    await expect(btn).toBeVisible();
    await expect(btn).toBeDisabled();
    await expect(btn).toHaveAttribute("aria-disabled", "true");
    await expect(btn).toHaveAttribute("title", /can't be started or stopped/);
    await btn.click({ force: true }); // a disabled button swallows the click
  }
  await expect(page.getByTestId("demo-power-note")).toContainText("Sandbox: servers can't be started or stopped in the demo.");
  await expect(page.getByTestId("demo-status")).toHaveText("Running");
  await expect(page.getByText("Force stop")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("desktop EN: ?tab= deep links take real tool ids and the first demo's aliases; unknown values open the console", async ({ page }) => {
  await openDemo(page, "?tab=plugins");
  await expect(tabBtn(page, "plugins")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("demo-files")).toBeVisible();
  await openDemo(page, "?tab=files");
  await expect(tabBtn(page, "files")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("demo-fm-table")).toBeVisible();
  for (const [query, tab] of [["addons", "plugins"], ["tools", "mctools"], ["packs", "resourcepack"], ["power", "console"], ["motd", "motd"], ["nope", "console"], ["proxy", "console"]] as const) {
    await openDemo(page, `?tab=${query}`);
    await expect(tabBtn(page, tab), `?tab=${query}`).toHaveAttribute("aria-selected", "true");
  }
  await openDemo(page, "?tab=mctools");
  await expect(page.getByTestId("demo-restart-steps")).toBeVisible();
});

test("desktop EN: crash doctor cycle (simulate crash -> diagnosis -> fix -> online) and sample fix -> applied -> undo", async ({ page }) => {
  await openDemo(page);
  await expect(page.getByTestId("demo-doctor")).toBeVisible();

  await page.getByTestId("demo-simulate-crash").click();
  await expect(page.getByTestId("demo-status")).toHaveText("Crashed");
  await expect(page.getByTestId("demo-diagnosis")).toBeVisible();
  await expect(page.getByTestId("demo-simulate-crash")).toBeDisabled();
  await page.getByTestId("demo-fix").click();
  await expect(page.getByTestId("demo-diagnosis")).toHaveCount(0);
  await expect(page.getByTestId("demo-status")).toHaveText("Running"); // auto-waits through STARTING (1.6 s)
  await expect(page.getByTestId("demo-simulate-crash")).toBeEnabled();

  await expect(page.getByTestId("demo-doctor-result")).toBeVisible();
  await page.getByTestId("demo-doctor-fix").click();
  await expect(page.getByTestId("demo-doctor-applied")).toBeVisible();
  await expect(page.getByTestId("demo-doctor-fix")).toHaveCount(0);
  await page.getByTestId("demo-doctor-undo").click();
  await expect(page.getByTestId("demo-doctor-applied")).toHaveCount(0);
  await expect(page.getByTestId("demo-doctor-fix")).toBeVisible();
});

test("desktop EN: Nether converter (1200, -800 -> 150, -100) and restart planner render on the tools tab", async ({ page }) => {
  await openDemo(page, "?tab=mctools");
  await expect(page.getByTestId("demo-nether-out")).toHaveText("150, -100");
  await expect(page.getByTestId("demo-restart-steps").locator("li").first()).toBeVisible();
});

test("desktop EN: plugins toggle, mock file add / remove, install from catalogue, and the jars show up in the file manager", async ({ page }) => {
  await openDemo(page, "?tab=plugins");
  await expect(page.getByTestId("demo-plugins-privacy")).toContainText(/nothing is uploaded/i);
  const summary = page.getByTestId("demo-files-summary");
  await expect(summary).toContainText("3 of 4 enabled");

  const toggle = page.getByTestId("demo-file-toggle-base-luckperms");
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("demo-file-base-luckperms")).toContainText(".disabled");
  await expect(summary).toContainText("2 of 4 enabled");

  // the same jar is renamed in /plugins of the file manager (it is managed there: no rename or delete)
  await tabBtn(page, "files").click();
  await page.getByRole("button", { name: "Open plugins", exact: true }).click();
  await expect(page.getByTestId("demo-fm-row-LuckPerms-5.4.jar.disabled")).toBeVisible();
  await expect(page.getByTestId("demo-fm-rename-LuckPerms-5.4.jar.disabled")).toHaveAttribute("aria-disabled", "true");
  await tabBtn(page, "plugins").click();
  await toggle.click();
  await expect(summary).toContainText("3 of 4 enabled");

  await page.getByTestId("demo-files-mock").click();
  const row = page.getByTestId("demo-files").locator("li", { hasText: "MyPlugin-1.0.jar" });
  await expect(row).toHaveCount(1);
  await expect(summary).toContainText("4 of 5 enabled");
  await row.getByRole("button", { name: /MyPlugin-1\.0\.jar/ }).click(); // remove button (aria-label contains the name)
  await expect(row).toHaveCount(0);
  await expect(summary).toContainText("3 of 4 enabled");

  const install = page.locator('[data-testid^="demo-addon-install-"]').first();
  const id = (await install.getAttribute("data-testid"))!.replace("demo-addon-install-", "");
  await install.click();
  await expect(page.getByTestId(`demo-addon-installed-${id}`)).toBeVisible();
});

test.describe("file manager", () => {
  const row = (page: Page, name: string) => page.getByTestId(`demo-fm-row-${name}`);
  const name = async (page: Page, value: string) => {
    await page.getByTestId("demo-fm-name-input").fill(value);
    await page.getByTestId("demo-fm-dialog-ok").click();
  };

  test("desktop EN: opens at the root of a Paper server, navigates into plugins/ and back with the breadcrumb and '..'", async ({ page }) => {
    await openDemo(page, "?tab=files");
    for (const n of ["server.properties", "eula.txt", "ops.json", "whitelist.json", "bukkit.yml", "spigot.yml", "config", "plugins", "world", "logs", "backups"]) await expect(row(page, n)).toHaveCount(1);
    await expect(page.getByTestId("demo-files-privacy")).toHaveText("Files stay in your browser and are never uploaded.");
    await page.getByRole("button", { name: "Open plugins", exact: true }).click();
    await expect(row(page, "LuckPerms")).toBeVisible();
    await expect(row(page, "WorldEdit-7.3.jar")).toBeVisible();
    await expect(page.getByTestId("demo-crumb-plugins")).toHaveAttribute("aria-current", "page");
    await page.getByRole("button", { name: "Open LuckPerms", exact: true }).click();
    await expect(row(page, "config.yml")).toBeVisible();
    await page.getByTestId("demo-fm-up").click();
    await expect(row(page, "WorldEdit-7.3.jar")).toBeVisible();
    await page.getByTestId("demo-crumb-root").click();
    await expect(row(page, "server.properties")).toBeVisible();
    await expect(page.getByTestId("demo-fm-up")).toHaveCount(0);
  });

  test("desktop EN: new folder, rename, delete (with confirm) and a name that tries to leave the folder", async ({ page }) => {
    await openDemo(page, "?tab=files");
    await page.getByTestId("demo-fm-new-folder").click();
    await name(page, "mods");
    await expect(row(page, "mods")).toBeVisible();
    // duplicates are refused inside the dialog
    await page.getByTestId("demo-fm-new-folder").click();
    await name(page, "MODS");
    await expect(page.getByTestId("demo-fm-dialog-error")).toContainText(/already exists/i);
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.getByTestId("demo-fm-rename-mods").click();
    await name(page, "../../old-mods");
    await expect(row(page, "old-mods")).toBeVisible();
    await expect(row(page, "mods")).toHaveCount(0);

    await page.getByTestId("demo-fm-delete-old-mods").click();
    await expect(page.getByRole("dialog")).toContainText(/Delete 1 item/);
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(row(page, "old-mods")).toBeVisible();
    await page.getByTestId("demo-fm-delete-old-mods").click();
    await page.getByTestId("demo-fm-confirm-ok").click();
    await expect(row(page, "old-mods")).toHaveCount(0);
  });

  test("desktop EN: edit a config, Ctrl+S saves in memory, closing with unsaved edits asks first, Reset restores the fixture", async ({ page }) => {
    await openDemo(page, "?tab=files");
    const writes = watchWrites(page);
    await page.getByTestId("demo-fm-edit-server.properties").click();
    const area = page.getByRole("textbox", { name: "Edit server.properties" });
    await expect(area).toHaveValue(/motd=Demo SMP/);
    await area.fill("motd=Edited in the demo\n");
    await expect(page.getByTestId("demo-fm-editor-state")).toContainText(/Unsaved changes/);
    await area.press("Control+s");
    await expect(page.getByTestId("demo-fm-editor-state")).toHaveText("Saved");

    // closing with unsaved changes asks
    await area.fill("motd=Not saved\n");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Discard unsaved changes?" })).toBeVisible();
    await page.getByTestId("demo-fm-confirm-ok").click();
    await expect(page.getByTestId("demo-fm-editor")).toHaveCount(0);

    await page.getByTestId("demo-fm-edit-server.properties").click();
    await expect(page.getByRole("textbox", { name: "Edit server.properties" })).toHaveValue("motd=Edited in the demo\n");
    await page.keyboard.press("Escape");

    await page.getByTestId("demo-fm-new-file").click();
    await name(page, "extra.yml");
    await expect(page.getByRole("textbox", { name: "Edit extra.yml" })).toHaveValue("");
    await page.keyboard.press("Escape");
    await expect(row(page, "extra.yml")).toBeVisible();

    await page.getByTestId("demo-fm-reset").click();
    await page.getByTestId("demo-fm-confirm-ok").click();
    await expect(row(page, "extra.yml")).toHaveCount(0);
    await page.getByTestId("demo-fm-edit-server.properties").click();
    await expect(page.getByRole("textbox", { name: "Edit server.properties" })).toHaveValue(/motd=Demo SMP/);
    expect(writes).toEqual([]);
  });

  test("desktop EN: the editor keeps focus across the 1.5 s telemetry tick, so typing is never lost", async ({ page }) => {
    await openDemo(page, "?tab=files");
    await page.getByTestId("demo-fm-edit-eula.txt").click();
    const area = page.getByRole("textbox", { name: "Edit eula.txt" });
    await area.fill("");
    await area.focus();
    await page.waitForTimeout(1700); // longer than one tick of the simulated metrics
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), "focus stays inside the dialog").toBe(true);
    await page.keyboard.type("abc");
    await page.waitForTimeout(1700);
    await page.keyboard.type("def");
    await expect(area).toHaveValue("abcdef");
  });

  test("desktop EN: select all in plugins/ skips the managed jars, and delete removes only unmanaged items", async ({ page }) => {
    await openDemo(page, "?tab=files");
    await page.getByRole("button", { name: "Open plugins", exact: true }).click();
    await page.getByLabel("Select all").check();
    await expect(page.getByTestId("demo-fm-delete-selected")).toContainText("Delete (1)"); // only the LuckPerms folder
    await page.getByTestId("demo-fm-delete-selected").click();
    await expect(page.getByRole("dialog")).toContainText("Delete 1 item(s)?");
    await page.getByTestId("demo-fm-confirm-ok").click();
    await expect(row(page, "LuckPerms")).toHaveCount(0);
    await expect(row(page, "WorldEdit-7.3.jar")).toHaveCount(1);
    await expect(page.getByLabel("Select all")).toBeDisabled(); // nothing selectable is left
    await expect(page.getByTestId("demo-fm-notice")).toHaveText("Deleted 1 item(s)");
  });

  test("desktop EN: a new folder, a rename or an upload cannot take the name of a plugin jar, and the jar rows stay unique", async ({ page }) => {
    await openDemo(page, "?tab=files");
    await page.getByRole("button", { name: "Open plugins", exact: true }).click();
    await page.getByTestId("demo-fm-new-folder").click();
    await name(page, "luckperms-5.4.jar");
    await expect(page.getByTestId("demo-fm-dialog-error")).toContainText(/already exists/i);
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByTestId("demo-fm-new-folder").click();
    await name(page, "tmp");
    await page.getByTestId("demo-fm-rename-tmp").click();
    await name(page, "WorldEdit-7.3.jar.disabled");
    await expect(page.getByTestId("demo-fm-dialog-error")).toContainText(/already exists/i);
    await page.getByRole("button", { name: "Cancel" }).click();
    await dragFile(page, "demo-files-drop", { name: "LuckPerms-5.4.jar", size: 50 }, ["drop"]);
    await expect(row(page, "LuckPerms-5.4 (2).jar")).toHaveCount(1);
    await expect(row(page, "LuckPerms-5.4.jar")).toHaveCount(1);
  });

  test("desktop EN: a file made in plugins/ keeps its name away from the Plugins tab, and /plugins itself is locked", async ({ page }) => {
    await openDemo(page, "?tab=files");
    await expect(row(page, "plugins").getByRole("button", { name: "Rename plugins" })).toHaveAttribute("aria-disabled", "true");
    await expect(row(page, "plugins").getByRole("button", { name: "Delete plugins" })).toHaveAttribute("aria-disabled", "true");
    await row(page, "plugins").getByRole("button", { name: "Delete plugins" }).click({ force: true });
    await expect(page.getByTestId("demo-files-error")).toContainText("required by the Plugins tab");
    await page.getByRole("button", { name: "Open plugins", exact: true }).click();
    await dragFile(page, "demo-files-drop", { name: "MyPlugin-1.0.jar", size: 50 }, ["drop"]);
    await expect(row(page, "MyPlugin-1.0.jar")).toHaveCount(1);
    await tabBtn(page, "plugins").click();
    await page.getByTestId("demo-files-mock").click();
    await expect(page.getByTestId("demo-files").locator("li", { hasText: "MyPlugin-1.1.jar" })).toHaveCount(1);
    await expect(page.getByTestId("demo-files").locator("li", { hasText: "MyPlugin-1.0.jar" })).toHaveCount(0);
  });

  test("desktop EN: dropping a file while the editor is open adds nothing and does not navigate", async ({ page }) => {
    await openDemo(page, "?tab=files");
    const url = page.url();
    await page.getByTestId("demo-fm-edit-eula.txt").click();
    await expect(page.getByTestId("demo-fm-editor")).toBeVisible();
    const [, prevented] = await dragFile(page, "demo-files-drop", { name: "late.jar", size: 20 }, ["dragover", "drop"]);
    expect(prevented, "the browser must still be stopped from opening the file").toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("demo-fm-editor")).toHaveCount(0);
    await expect(row(page, "late.jar")).toHaveCount(0);
    expect(page.url()).toBe(url);
  });

  test("desktop EN: Download and Snapshot are disabled with a reason, selected rows can be deleted together", async ({ page }) => {
    await openDemo(page, "?tab=files");
    const dl = row(page, "eula.txt").getByRole("button", { name: "Download eula.txt" });
    await expect(dl).toHaveAttribute("aria-disabled", "true");
    await dl.click({ force: true });
    await expect(page.getByTestId("demo-sandbox-toast")).toContainText("Sandbox: not available in the demo.");
    await row(page, "eula.txt").getByLabel("Select eula.txt").check();
    await row(page, "ops.json").getByLabel("Select ops.json").check();
    await page.getByTestId("demo-fm-delete-selected").click();
    await expect(page.getByRole("dialog")).toContainText("Delete 2 item(s)?");
    await page.getByTestId("demo-fm-confirm-ok").click();
    await expect(row(page, "eula.txt")).toHaveCount(0);
    await expect(row(page, "ops.json")).toHaveCount(0);
    await expect(row(page, "bukkit.yml")).toHaveCount(1);
  });

  test("desktop EN: the banner Reset restores the whole sandbox including the files", async ({ page }) => {
    await openDemo(page, "?tab=files");
    await row(page, "eula.txt").getByRole("button", { name: "Delete eula.txt" }).click();
    await page.getByTestId("demo-fm-confirm-ok").click();
    await expect(row(page, "eula.txt")).toHaveCount(0);
    await page.getByTestId("demo-banner").getByRole("button").first().click();
    await expect(row(page, "eula.txt")).toHaveCount(1);
  });

  /** A real row drag needs a dragstart; synthetic tests carry the same custom type the row sets, which is what the manager reads on drop. */
  const ROW_DRAG = "application/x-demo-fm-paths";
  const dragRows = (page: Page, testId: string, paths: string[], events: ("dragenter" | "dragover" | "dragleave" | "drop")[]) =>
    page.evaluate(
      ({ testId, paths, events, type }) => {
        const el = document.querySelector(`[data-testid="${testId}"]`);
        if (!el) throw new Error(`no element ${testId}`);
        const dt = new DataTransfer();
        dt.setData(type, JSON.stringify(paths));
        return events.map((t) => !el.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true })));
      },
      { testId, paths, events, type: ROW_DRAG },
    );
  const optInput = (page: Page, id: string) => page.getByTestId(`demo-move-opt-${id}`).locator("input");

  test("desktop EN: Move to... moves a file into a folder through the dialog and reports it", async ({ page }) => {
    await openDemo(page, "?tab=files");
    await row(page, "ops.json").getByRole("button", { name: "Move ops.json to another folder" }).click();
    await expect(page.getByRole("dialog")).toContainText("Move 1 item(s) to...");
    await expect(page.getByTestId("demo-move-ok")).toBeDisabled();
    await expect(optInput(page, "/")).toBeDisabled(); // already there
    await optInput(page, "config").check();
    await page.getByTestId("demo-move-ok").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row(page, "ops.json")).toHaveCount(0);
    await expect(page.getByTestId("demo-fm-notice")).toHaveText("Moved 1 item(s)");
    await expect(page.getByTestId("demo-crumb-config")).toHaveCount(0); // the destination is not opened
    await page.getByRole("button", { name: "Open config", exact: true }).click();
    await expect(row(page, "ops.json")).toBeVisible();
    await expect(row(page, "paper-global.yml")).toBeVisible();
  });

  test("desktop EN: the picker disables a folder and its descendants, and the selection Move button handles several items with a partial result", async ({ page }) => {
    await openDemo(page, "?tab=files");
    await row(page, "world").getByRole("button", { name: "Move world to another folder" }).click();
    await expect(optInput(page, "world")).toBeDisabled();
    await expect(optInput(page, "world/region")).toBeDisabled();
    await expect(page.getByTestId("demo-move-opt-world")).toContainText("a folder cannot move into itself");
    await expect(optInput(page, "plugins")).toBeEnabled();
    await page.getByRole("button", { name: "Cancel" }).click();
    // a file with the same name already lives in config/ -> the other one moves, this one is refused
    await page.getByRole("button", { name: "Open config", exact: true }).click();
    await page.getByTestId("demo-fm-new-file").click();
    await name(page, "ops.json");
    await page.getByTestId("demo-fm-save").waitFor();
    await page.keyboard.press("Escape");
    await page.getByTestId("demo-crumb-root").click();
    await row(page, "ops.json").getByLabel("Select ops.json").check();
    await row(page, "whitelist.json").getByLabel("Select whitelist.json").check();
    await page.getByTestId("demo-fm-move-selected").click();
    await optInput(page, "config").check();
    await page.getByTestId("demo-move-ok").click();
    await expect(row(page, "whitelist.json")).toHaveCount(0);
    await expect(row(page, "ops.json")).toHaveCount(1);
    await expect(page.getByTestId("demo-files-error")).toHaveText("Moved 1, skipped 1: ops.json: that name already exists there");
    await expect(page.getByTestId("demo-fm-move-selected")).toHaveCount(0); // selection cleared
  });

  test("desktop EN: the picker works from the keyboard (arrow keys choose, Enter moves) and keeps the focus on the table afterwards", async ({ page }) => {
    await openDemo(page, "?tab=files");
    await row(page, "eula.txt").getByRole("button", { name: "Move eula.txt to another folder" }).click();
    await optInput(page, "backups").focus();
    await page.keyboard.press("ArrowDown");
    await expect(optInput(page, "config")).toBeChecked();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row(page, "eula.txt")).toHaveCount(0);
    await expect(page.getByTestId("demo-fm-table").locator("xpath=..")).toBeFocused();
  });

  test("desktop EN: locked and managed rows cannot be moved, and a folder leaves plugins/ and comes back", async ({ page }) => {
    await openDemo(page, "?tab=files");
    await expect(row(page, "plugins").getByRole("button", { name: "Move plugins to another folder" })).toHaveAttribute("aria-disabled", "true");
    await expect(row(page, "plugins").locator('[draggable="true"]')).toHaveCount(0);
    await page.getByRole("button", { name: "Open plugins", exact: true }).click();
    await expect(row(page, "WorldEdit-7.3.jar").getByRole("button", { name: "Move WorldEdit-7.3.jar to another folder" })).toHaveAttribute("aria-disabled", "true");
    await expect(row(page, "WorldEdit-7.3.jar").locator('[draggable="true"]')).toHaveCount(0);
    await row(page, "LuckPerms").getByRole("button", { name: "Move LuckPerms to another folder" }).click();
    await expect(optInput(page, "plugins")).toBeDisabled(); // same folder
    await optInput(page, "/").check();
    await page.getByTestId("demo-move-ok").click();
    await expect(row(page, "LuckPerms")).toHaveCount(0);
    await page.getByTestId("demo-crumb-root").click();
    await expect(row(page, "LuckPerms")).toBeVisible();
  });

  test("desktop EN: dragging a row onto a folder row moves it; an internal drag never uploads and the neutral highlight shows", async ({ page }) => {
    await openDemo(page, "?tab=files");
    const writes = watchWrites(page);
    const url = page.url();
    await row(page, "ops.json").locator('[draggable="true"]').dragTo(row(page, "config"));
    await expect(row(page, "ops.json")).toHaveCount(0);
    await expect(page.getByTestId("demo-fm-notice")).toHaveText("Moved 1 item(s)");
    await page.getByRole("button", { name: "Open config", exact: true }).click();
    await expect(row(page, "ops.json")).toBeVisible();

    // synthetic: highlight on dragover (neutral, not the upload overlay), cleared on dragleave, never an upload
    const [, overPrevented] = await dragRows(page, "demo-fm-up-row", ["/config/ops.json"], ["dragenter", "dragover"]);
    expect(overPrevented, "dragover must be cancelled so the row is a drop target").toBe(true);
    await expect(page.getByTestId("demo-fm-up-row")).toHaveClass(/outline-white\/50/);
    await expect(page.getByTestId("demo-files-overlay")).toHaveCount(0);
    await expect(page.getByTestId("demo-files-drop")).not.toHaveClass(/border-white\/40/);
    await dragRows(page, "demo-fm-up-row", ["/config/ops.json"], ["dragleave"]);
    await expect(page.getByTestId("demo-fm-up-row")).not.toHaveClass(/outline-white\/50/);
    // dropping a row on empty space of the zone: cancelled (no navigation), nothing moves, nothing uploads
    const [zonePrevented] = await dragRows(page, "demo-files-drop", ["/config/ops.json"], ["drop"]);
    expect(zonePrevented).toBe(true);
    await expect(row(page, "ops.json")).toHaveCount(1);
    await expect(page.locator('[data-testid^="demo-fm-row-"]')).toHaveCount(2);
    // the '..' row and a breadcrumb are targets too
    const [dropPrevented] = await dragRows(page, "demo-fm-up-row", ["/config/ops.json"], ["drop"]);
    expect(dropPrevented).toBe(true);
    await expect(row(page, "ops.json")).toHaveCount(0);
    await page.getByTestId("demo-crumb-root").click();
    await expect(row(page, "ops.json")).toHaveCount(1);
    await page.getByRole("button", { name: "Open config", exact: true }).click();
    await dragRows(page, "demo-crumb-root", ["/config/paper-global.yml"], ["drop"]);
    await expect(row(page, "paper-global.yml")).toHaveCount(0);
    // an OS file drop still uploads, to the open folder
    await dragFile(page, "demo-files-drop", { name: "real-upload.jar", size: 100 }, ["drop"]);
    await expect(row(page, "real-upload.jar")).toHaveCount(1);
    expect(page.url()).toBe(url);
    expect(writes).toEqual([]);
  });

  test("desktop EN: crafted drop payloads on a folder row move nothing and raise no errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await openDemo(page, "?tab=files");
    const names = () => page.locator('[data-testid^="demo-fm-row-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    const before = await names();
    const big = Array.from({ length: 300 }, (_, i) => (i === 250 ? "/ops.json" : `/missing-${i}`));
    const payloads: { type: string; value: string }[] = [
      { type: ROW_DRAG, value: "{not json" },
      { type: ROW_DRAG, value: JSON.stringify({ a: 1 }) },
      { type: ROW_DRAG, value: JSON.stringify("/ops.json") },
      { type: ROW_DRAG, value: JSON.stringify(["/../x"]) },
      { type: ROW_DRAG, value: JSON.stringify(["//ops.json"]) },
      { type: ROW_DRAG, value: JSON.stringify([42, null, {}]) },
      { type: ROW_DRAG, value: JSON.stringify(["/plugins/WorldEdit-7.3.jar"]) },
      { type: ROW_DRAG, value: JSON.stringify(["/plugins"]) },
      { type: ROW_DRAG, value: JSON.stringify(big) },
      { type: "text/plain", value: "/ops.json" },
    ];
    for (const p of payloads) {
      await page.evaluate(({ p }) => {
        const el = document.querySelector('[data-testid="demo-fm-row-config"]')!;
        const dt = new DataTransfer();
        dt.setData(p.type, p.value);
        for (const t of ["dragover", "drop"]) el.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true }));
      }, { p });
      expect(await names(), `payload ${p.type} ${p.value.slice(0, 30)}`).toEqual(before);
    }
    expect(errors).toEqual([]);
  });

  test("desktop EN: a drop on a folder row while the move dialog is open moves nothing and is still cancelled", async ({ page }) => {
    await openDemo(page, "?tab=files");
    await row(page, "ops.json").getByRole("button", { name: "Move ops.json to another folder" }).click();
    const [prevented] = await dragRows(page, "demo-fm-row-config", ["/ops.json"], ["drop"]);
    expect(prevented).toBe(true);
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(row(page, "ops.json")).toHaveCount(1);
  });

  test("desktop EN: dropping a dragged row while the move dialog is open moves nothing, and Reset restores the fixture", async ({ page }) => {
    await openDemo(page, "?tab=files");
    await row(page, "ops.json").getByRole("button", { name: "Move ops.json to another folder" }).click();
    const [prevented] = await dragRows(page, "demo-files-drop", ["/ops.json"], ["drop"]);
    expect(prevented).toBe(true);
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(row(page, "ops.json")).toHaveCount(1);
    await dragRows(page, "demo-fm-row-config", ["/ops.json", "/eula.txt"], ["dragover", "drop"]);
    await expect(row(page, "ops.json")).toHaveCount(0);
    await expect(row(page, "eula.txt")).toHaveCount(0);
    await page.getByTestId("demo-fm-reset").click();
    await page.getByTestId("demo-fm-confirm-ok").click();
    await expect(row(page, "ops.json")).toHaveCount(1);
    await expect(row(page, "eula.txt")).toHaveCount(1);
  });
});

test.describe("console resource chart", () => {
  const sample = (page: Page) => page.evaluate(() => `${document.querySelector('[data-testid="demo-chart-cpu"]')?.textContent}|${document.querySelector('[data-testid="demo-chart-net"]')?.textContent}`);

  test("desktop EN: the card sits under the console, is labelled, and its numbers advance with the telemetry tick", async ({ page }) => {
    await openDemo(page);
    const chart = page.getByTestId("demo-chart");
    await expect(chart).toBeVisible();
    await expect(chart).toContainText("Resource usage");
    await expect(chart.locator('[role="img"]').nth(0)).toHaveAttribute("aria-label", /^CPU usage: \d+%$/);
    await expect(chart.locator('[role="img"]').nth(1)).toHaveAttribute("aria-label", /^Network traffic: [\d.]+ KB\/s$/);
    await expect(chart.locator('[role="img"]')).toHaveCount(2);
    await expect(chart.locator("svg path")).toHaveCount(4);
    const first = await sample(page);
    await expect.poll(() => sample(page), { timeout: 8000 }).not.toBe(first);
    const [con, box] = await Promise.all([page.getByTestId("demo-console").boundingBox(), chart.boundingBox()]);
    expect(box!.y).toBeGreaterThan(con!.y + con!.height - 1);
    await expect(chart.locator("path").first()).toHaveCSS("transition-duration", "0s");
  });

  test("desktop EN: a simulated crash drops the chart to zero with an offline hint, and the fix brings it back", async ({ page }) => {
    await openDemo(page);
    await page.getByTestId("demo-simulate-crash").click();
    await expect(page.getByTestId("demo-chart-cpu")).toHaveText("0%");
    await expect(page.getByTestId("demo-chart-net")).toHaveText("0.0 KB/s");
    await expect(page.getByTestId("demo-chart-hint")).toContainText("Offline");
    await page.getByTestId("demo-fix").click();
    await expect(page.getByTestId("demo-chart-hint")).toContainText("Restarting");
    await expect(page.getByTestId("demo-chart-hint")).toContainText("Last 90 s", { timeout: 8000 });
    await expect(page.getByTestId("demo-chart-cpu")).not.toHaveText("0%");
  });

  test("desktop AR cookie: the card is Arabic while the numbers stay left-to-right", async ({ page }) => {
    await useArabic(page);
    await openDemo(page);
    await expect(page.getByTestId("demo-chart")).toContainText("استهلاك الموارد");
    await expect(page.getByTestId("demo-chart-cpu")).toHaveAttribute("dir", "ltr");
  });
});

test("desktop EN: read-only tabs explain every disabled action and keep harmless settings in memory", async ({ page }) => {
  await openDemo(page, "?tab=properties");
  const writes = watchWrites(page);
  const pvp = page.getByTestId("demo-prop-pvp");
  await expect(pvp).toHaveAttribute("aria-checked", "true");
  await pvp.click();
  await expect(pvp).toHaveAttribute("aria-checked", "false");
  await page.getByTestId("demo-prop-difficulty").selectOption("hard");
  await tabBtn(page, "players").click();
  await expect(page.getByTestId("demo-readonly-players")).toContainText("Herobrine");
  await page.getByRole("button", { name: "Kick" }).first().click({ force: true });
  await expect(page.getByTestId("demo-sandbox-toast")).toContainText("Sandbox: not available in the demo.");
  await tabBtn(page, "backups").click();
  await expect(page.getByRole("button", { name: "Create backup" })).toHaveAttribute("aria-disabled", "true");
  await tabBtn(page, "bedrock").click();
  await page.getByTestId("demo-prop-bedrock").click({ force: true });
  await expect(page.getByTestId("demo-prop-bedrock")).toHaveAttribute("aria-checked", "false"); // locked: only the notice
  await tabBtn(page, "properties").click();
  await expect(pvp).toHaveAttribute("aria-checked", "false"); // memory survives switching tabs
  expect(writes).toEqual([]);
});

test("desktop EN: MOTD preview and counter react to a preset", async ({ page }) => {
  await openDemo(page, "?tab=motd");
  await expect(page.getByTestId("demo-motd-preview")).toContainText("Demo SMP");
  await expect(page.getByTestId("demo-motd-count")).toHaveText(/^\d+\/60 characters$/);
  await page.locator("#demo-panel-motd").getByRole("button", { name: "Ice", exact: true }).click();
  await expect(page.getByTestId("demo-motd-input")).toHaveValue("&b&lDriftPVP &3» &fKitPvP &7Join now");
  await expect(page.getByTestId("demo-motd-preview")).toContainText("DriftPVP");
});

test("desktop AR cookie: dir=rtl, Arabic tab labels, no raw demo.* keys", async ({ page }) => {
  await useArabic(page);
  await openDemo(page);
  await expect(page.locator("[data-lang]").first()).toHaveAttribute("dir", "rtl");
  await expect(page.locator("[data-lang]").first()).toHaveAttribute("lang", "ar");
  for (const id of TABS) {
    await expect(tabBtn(page, id)).toContainText(TAB_LABEL_AR[id]);
    await tabBtn(page, id).click();
    await expect(page.locator(`#demo-panel-${id}`)).toBeVisible();
    expect(await page.locator("body").innerText()).not.toMatch(RAW_KEY);
  }
});

test.describe("synthetic file drops (no navigation, no network writes)", () => {
  test("files tab: a dropped .jar adds a temporary row in the current folder; highlight on dragover/dragleave", async ({ page }) => {
    await openDemo(page, "?tab=files");
    const writes = watchWrites(page);
    const url = page.url();
    const zone = page.getByTestId("demo-files-drop");

    // Retry the synthetic enter: a dispatch that lands before hydration attaches the handlers would be lost.
    await expect(async () => {
      await dragFile(page, "demo-files-drop", { name: "test-plugin.jar", size: 2048 }, ["dragenter", "dragover"]);
      await expect(zone).toHaveClass(/border-white\/40/, { timeout: 500 });
    }).toPass({ timeout: 8000 });
    await dragFile(page, "demo-files-drop", { name: "test-plugin.jar", size: 2048 }, ["dragleave"]);
    await expect(zone).not.toHaveClass(/border-white\/40/);

    const [prevented] = await dragFile(page, "demo-files-drop", { name: "test-plugin.jar", size: 2048 }, ["drop"]);
    expect(prevented, "drop handler must preventDefault so the browser does not open/download the file").toBe(true);
    await expect(page.getByTestId("demo-fm-row-test-plugin.jar")).toHaveCount(1);
    await expect(page.getByTestId("demo-files-error")).toHaveText("");
    await expect(zone).not.toHaveClass(/border-white\/40/);
    // it landed in the folder that was open (root), and a drop while inside plugins/ lands there
    await page.getByRole("button", { name: "Open plugins", exact: true }).click();
    await expect(page.getByTestId("demo-fm-row-test-plugin.jar")).toHaveCount(0);
    await dragFile(page, "demo-files-drop", { name: "inside.jar", size: 100 }, ["drop"]);
    await expect(page.getByTestId("demo-fm-row-inside.jar")).toHaveCount(1);
    expect(page.url()).toBe(url);
    expect(writes, "no server action / API request while dropping").toEqual([]);
  });

  test("files tab: empty and over-10 MB files are rejected with the error message, and the ninth temporary file is refused", async ({ page }) => {
    await openDemo(page, "?tab=files");
    const error = page.getByTestId("demo-files-error");
    await dragFile(page, "demo-files-drop", { name: "empty.jar", size: 0 }, ["drop"]);
    await expect(error).toContainText(/empty/i);
    await dragFile(page, "demo-files-drop", { name: "huge.jar", size: 10 * 1024 * 1024 + 1 }, ["drop"]);
    await expect(error).toContainText(/larger than 10/i);
    await expect(page.locator('[data-testid^="demo-fm-row-"]', { hasText: /huge\.jar|empty\.jar/ })).toHaveCount(0);
    for (let i = 0; i < 8; i++) await dragFile(page, "demo-files-drop", { name: `f${i}.jar`, size: 10 }, ["drop"]);
    await expect(page.getByTestId("demo-fm-row-f7.jar")).toHaveCount(1);
    await dragFile(page, "demo-files-drop", { name: "f8.jar", size: 10 }, ["drop"]);
    await expect(error).toContainText(/up to 8 temporary files/i);
    await expect(page.getByTestId("demo-fm-row-f8.jar")).toHaveCount(0);
  });

  test("files tab: the sr-only file input adds files too, and a small text upload can be viewed as plain text", async ({ page }) => {
    await openDemo(page, "?tab=files");
    await page.getByLabel("Choose files to upload").setInputFiles({ name: "picked.jar", mimeType: "application/java-archive", buffer: Buffer.alloc(4096) });
    await expect(page.getByTestId("demo-fm-row-picked.jar")).toHaveCount(1);
    await expect(page.getByTestId("demo-fm-edit-picked.jar")).toHaveCount(0); // binary: no editor
    await page.getByLabel("Choose files to upload").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("<b>not html</b> hello") });
    await page.getByTestId("demo-fm-edit-notes.txt").click();
    await expect(page.getByRole("textbox", { name: "Edit notes.txt" })).toHaveValue("<b>not html</b> hello");
    await expect(page.getByTestId("demo-fm-editor").locator("b")).toHaveCount(0);
  });

  test("packs tab: a dropped .zip shows the preview and the nothing-uploaded line; a non-zip is rejected; highlight toggles", async ({ page }) => {
    await openDemo(page, "?tab=packs");
    const writes = watchWrites(page);
    const url = page.url();
    const zone = page.getByTestId("demo-dropzone");
    await expect(zone).toContainText(/nothing is uploaded/i);

    await dragFile(page, "demo-dropzone", { name: "test-pack.zip", size: 4096, type: "application/zip" }, ["dragenter", "dragover"]);
    await expect(zone).toHaveClass(/border-white\/40/);
    await dragFile(page, "demo-dropzone", { name: "test-pack.zip", size: 4096, type: "application/zip" }, ["dragleave"]);
    await expect(zone).not.toHaveClass(/border-white\/40/);

    const [prevented] = await dragFile(page, "demo-dropzone", { name: "test-pack.zip", size: 4096, type: "application/zip" }, ["drop"]);
    expect(prevented).toBe(true);
    const preview = page.getByTestId("demo-pack-preview");
    await expect(preview).toContainText("test-pack.zip");
    await expect(preview).toContainText(/looks good/i);

    await dragFile(page, "demo-dropzone", { name: "notes.txt", size: 100, type: "text/plain" }, ["drop"]);
    await expect(preview).toContainText("notes.txt");
    await expect(preview).toContainText(/only \.zip resource packs/i);

    await dragFile(page, "demo-dropzone", { name: "empty.zip", size: 0, type: "application/zip" }, ["drop"]);
    await expect(preview).toContainText(/this file is empty/i);

    expect(page.url()).toBe(url);
    expect(writes).toEqual([]);
    // The 250 MB pack limit is not exercised: allocating a 250 MB File in the page is too heavy for a smoke test.
  });

  test("packs tab: the sr-only file input previews a zip and rejects a non-zip", async ({ page }) => {
    await openDemo(page, "?tab=packs");
    const input = page.getByLabel("Choose a resource pack zip");
    await input.setInputFiles({ name: "picked-pack.zip", mimeType: "application/zip", buffer: Buffer.alloc(2048) });
    await expect(page.getByTestId("demo-pack-preview")).toContainText("picked-pack.zip");
    await input.setInputFiles({ name: "readme.txt", mimeType: "text/plain", buffer: Buffer.alloc(10) });
    await expect(page.getByTestId("demo-pack-preview")).toContainText(/only \.zip/i);
  });
});

test.describe("mobile 390x844 touch", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

  const noHorizontalOverflow = (page: Page) =>
    page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && document.body.scrollWidth <= document.documentElement.clientWidth);

  for (const lang of ["en", "ar"] as const) {
    test(`${lang.toUpperCase()}: no horizontal overflow on any tab (doctor open on console), banner is static and short`, async ({ page }) => {
      if (lang === "ar") await useArabic(page);
      await openDemo(page);
      const banner = page.getByTestId("demo-banner");
      // The banner is `sm:sticky`: on a phone it must scroll away instead of eating the viewport.
      expect(await banner.evaluate((el) => getComputedStyle(el).position)).toBe("static");
      expect((await banner.boundingBox())!.height).toBeLessThanOrEqual(844 * 0.25);
      if (lang === "ar") await expect(page.locator("[data-lang]").first()).toHaveAttribute("dir", "rtl");

      for (const id of TABS) {
        await tabBtn(page, id).tap();
        await expect(page.locator(`#demo-panel-${id}`)).toBeVisible();
        if (id === "console") {
          await page.getByTestId("demo-simulate-crash").tap();
          await expect(page.getByTestId("demo-diagnosis")).toBeVisible();
        }
        expect(await noHorizontalOverflow(page), `horizontal overflow on ${id} (${lang})`).toBe(true);
      }
    });
  }

  /*
   * Touch-target audit. On a coarse pointer globals.css has an UNLAYERED rule
   *   @media (pointer: coarse) { .btn.btn-sm, .btn-sm { min-height: 2.5rem } }
   * which beats the layered utility `min-h-11`, so a `.btn-sm` with a plain `min-h-11` is only guaranteed 40px (it is
   * usually taller because of its content/line-height). Only `min-h-11!` (the banner Reset / Deploy buttons) keeps 44px.
   * Thresholds used: 44px for everything else (tabs, switches, power buttons, swatches, links, `tab-pill`s, file-manager row buttons, the copy
   * button) and 40px for `.btn-sm` controls without `min-h-11!`. Controls below their threshold are listed in the
   * failure message; the sr-only <input type=file> (1px by design, opened through a visible button) is not in the selector.
   */
  for (const lang of ["en", "ar"] as const) {
    test(`${lang.toUpperCase()}: touch targets: visible buttons, tabs, switches and links meet 44px (40px for .btn-sm), on every tab`, async ({ page }) => {
      if (lang === "ar") await useArabic(page);
      await openDemo(page);
      expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), "emulated touch device must report a coarse pointer").toBe(true);
      const small: string[] = [];
      const summary: string[] = [];
      let tabsSeen = 0;
      for (const id of TABS) {
        await tabBtn(page, id).tap();
        await expect(page.locator(`#demo-panel-${id}`)).toBeVisible();
        const res = await page.evaluate(() => {
          const out: string[] = [];
          const min: Record<string, number> = {};
          let count = 0;
          let reset = false;
          let deploy = false;
          for (const el of document.querySelectorAll<HTMLElement>("button, [role=tab], [role=switch], a[href]")) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0 || el.closest("[hidden]")) continue;
            const cls = typeof el.className === "string" ? el.className : "";
            const strict = cls.includes("min-h-11!");
            const need = cls.includes("btn-sm") && !strict ? 40 : 44;
            const role = el.getAttribute("role");
            const group = role === "tab" ? "tab" : role === "switch" ? "switch" : el.tagName === "A" ? "link" : strict ? "banner-btn" : cls.includes("btn-sm") ? "btn-sm" : "button";
            min[group] = Math.min(min[group] ?? 1e9, Math.round(r.height * 10) / 10);
            count++;
            const t = el.textContent ?? "";
            if (el.closest('[data-testid="demo-banner"]') && strict) {
              if (el.getAttribute("href") === "/plans") deploy = true;
              else reset = true;
            }
            if (r.height + 0.5 < need) out.push(`${Math.round(r.height * 10) / 10}px < ${need}px: ${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? t).trim().slice(0, 40)}" [${cls.slice(0, 60)}]`);
          }
          return { out, min, count, banner: reset && deploy };
        });
        // Not vacuous: banner Reset+Deploy, 19 phone-strip tabs, copy button and 3 power buttons are always visible.
        expect(res.count, `audited controls on ${id}`).toBeGreaterThanOrEqual(25);
        expect(res.banner, `banner Reset and Deploy (min-h-11!) audited on ${id}`).toBe(true);
        tabsSeen++;
        summary.push(`${id}: n=${res.count} min=${JSON.stringify(res.min)}`);
        small.push(...res.out.map((f) => `${id}: ${f}`));
      }
      test.info().annotations.push({ type: "touch-audit", description: summary.join("\n") });
      expect(tabsSeen, "all 19 tabs audited").toBe(TABS.length);
      // Known inconsistency: unlayered `@media (pointer: coarse) { .btn-sm { min-height: 2.5rem } }` beats `min-h-11`, hence 40px for .btn-sm.
      expect(small, "controls below the touch-target threshold").toEqual([]);
    });
  }
});
