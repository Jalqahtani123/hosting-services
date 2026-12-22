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

const TABS = ["power", "console", "addons", "packs", "motd", "tools"] as const;
const TAB_LABEL_EN: Record<(typeof TABS)[number], string> = {
  power: "Power & Telemetry",
  console: "Console & Crash Doctor",
  addons: "Plugins & Mods",
  packs: "Resource Pack",
  motd: "Visual Settings & MOTD",
  tools: "Minecraft Tools",
};
const TAB_LABEL_AR: Record<(typeof TABS)[number], string> = {
  power: "التشغيل والمراقبة",
  console: "الكونسول وطبيب الأعطال",
  addons: "الإضافات والمودات",
  packs: "حزمة الموارد",
  motd: "الإعدادات المرئية والـ MOTD",
  tools: "أدوات ماينكرافت",
};
/** Namespaces of the demo i18n keys: if one of these shows up as visible text, a translation is missing. */
const RAW_KEY = /\bdemo\.(tab|banner|files|pack|doc|dx|nether|rs|motd|meter|btn|pw|con|status|hdr|reset|deploy|copy|kind|addon|color|fmt)\b/i;

test.use({ serviceWorkers: "block" });

async function openDemo(page: Page, query = "") {
  await page.goto(`${BASE}/demo${query}`);
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  // The banner is in the SSR HTML: wait until React attached its props to the tab buttons, or early clicks/taps are lost.
  await page.waitForFunction(() => {
    const el = document.querySelector("#demo-tab-power");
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

test("desktop EN: loads with the banner, no console errors, and every tab switches", async ({ page }) => {
  await openDemo(page);
  await expect(page.getByTestId("demo-banner-note")).toContainText(/never saved to a real server/i);
  await expect(page.getByTestId("demo-status")).toHaveText("Online");
  for (const id of ["cpu", "ram", "tps", "players"]) await expect(page.getByTestId(`demo-${id}`)).toBeVisible();
  await expect(page.getByTestId("demo-tps")).toHaveText(/^TPS\s*(19\.[5-9]|20\.0)$/);

  for (const id of TABS) {
    const tab = page.locator(`#demo-tab-${id}`);
    await expect(tab).toHaveText(TAB_LABEL_EN[id]);
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(`#demo-panel-${id}`)).toBeVisible();
    for (const other of TABS.filter((t) => t !== id)) {
      await expect(page.locator(`#demo-tab-${other}`)).toHaveAttribute("aria-selected", "false");
      await expect(page.locator(`#demo-panel-${other}`)).toBeHidden();
    }
    expect(await page.locator("body").innerText(), `raw i18n key on ${id}`).not.toMatch(RAW_KEY);
  }
});

test("desktop EN: ?tab= deep links open the matching tab and unknown values fall back to the first", async ({ page }) => {
  await openDemo(page, "?tab=addons");
  await expect(page.locator("#demo-tab-addons")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("demo-files")).toBeVisible();
  await openDemo(page, "?tab=tools");
  await expect(page.locator("#demo-tab-tools")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("demo-restart-steps")).toBeVisible();
  await openDemo(page, "?tab=files");
  await expect(page.locator("#demo-tab-power")).toHaveAttribute("aria-selected", "true");
});

test("desktop EN: crash doctor cycle (simulate crash -> diagnosis -> fix -> online) and sample fix -> applied -> undo", async ({ page }) => {
  await openDemo(page, "?tab=console");
  await expect(page.getByTestId("demo-doctor")).toBeVisible();

  await page.getByTestId("demo-simulate-crash").click();
  await expect(page.getByTestId("demo-status")).toHaveText("Crashed");
  await expect(page.getByTestId("demo-diagnosis")).toBeVisible();
  await expect(page.getByTestId("demo-simulate-crash")).toBeDisabled();
  await page.getByTestId("demo-fix").click();
  await expect(page.getByTestId("demo-diagnosis")).toHaveCount(0);
  await expect(page.getByTestId("demo-status")).toHaveText("Online"); // auto-waits through STARTING (1.6 s)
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
  await openDemo(page, "?tab=tools");
  await expect(page.getByTestId("demo-nether-out")).toHaveText("150, -100");
  await expect(page.getByTestId("demo-restart-steps").locator("li").first()).toBeVisible();
});

test("desktop EN: server files toggle, mock file add / remove, install from catalogue, privacy note", async ({ page }) => {
  await openDemo(page, "?tab=addons");
  await expect(page.getByTestId("demo-files-privacy")).toContainText(/nothing is uploaded/i);
  const summary = page.getByTestId("demo-files-summary");
  await expect(summary).toContainText("3 of 4 enabled");

  const toggle = page.getByTestId("demo-file-toggle-base-luckperms");
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("demo-file-base-luckperms")).toContainText(".disabled");
  await expect(summary).toContainText("2 of 4 enabled");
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
    await expect(page.locator(`#demo-tab-${id}`)).toHaveText(TAB_LABEL_AR[id]);
    await page.locator(`#demo-tab-${id}`).click();
    await expect(page.locator(`#demo-panel-${id}`)).toBeVisible();
    expect(await page.locator("body").innerText()).not.toMatch(RAW_KEY);
  }
});

test.describe("synthetic file drops (no navigation, no network writes)", () => {
  test("files tab: a dropped .jar adds a temp row and updates the summary; highlight on dragover/dragleave", async ({ page }) => {
    await openDemo(page, "?tab=addons");
    const writes = watchWrites(page);
    const url = page.url();
    const zone = page.getByTestId("demo-files-drop");

    await dragFile(page, "demo-files-drop", { name: "test-plugin.jar", size: 2048 }, ["dragenter", "dragover"]);
    await expect(zone).toHaveClass(/border-indigo-300\/60/);
    await dragFile(page, "demo-files-drop", { name: "test-plugin.jar", size: 2048 }, ["dragleave"]);
    await expect(zone).not.toHaveClass(/border-indigo-300\/60/);

    const [prevented] = await dragFile(page, "demo-files-drop", { name: "test-plugin.jar", size: 2048 }, ["drop"]);
    expect(prevented, "drop handler must preventDefault so the browser does not open/download the file").toBe(true);
    await expect(page.getByTestId("demo-files").locator("li", { hasText: "test-plugin.jar" })).toHaveCount(1);
    await expect(page.getByTestId("demo-files-summary")).toContainText("4 of 5 enabled");
    await expect(page.getByTestId("demo-files-error")).toHaveText("");
    await expect(zone).not.toHaveClass(/border-indigo-300\/60/);
    expect(page.url()).toBe(url);
    expect(writes, "no server action / API request while dropping").toEqual([]);
  });

  test("files tab: empty and over-10 MB files are rejected with the error message (the demo has no extension filter, only size/count caps)", async ({ page }) => {
    await openDemo(page, "?tab=addons");
    const error = page.getByTestId("demo-files-error");
    await dragFile(page, "demo-files-drop", { name: "empty.jar", size: 0 }, ["drop"]);
    await expect(error).toContainText(/empty/i);
    await dragFile(page, "demo-files-drop", { name: "huge.jar", size: 10 * 1024 * 1024 + 1 }, ["drop"]);
    await expect(error).toContainText(/larger than 10/i);
    await expect(page.getByTestId("demo-files").locator("li", { hasText: /huge\.jar|empty\.jar/ })).toHaveCount(0);
    await expect(page.getByTestId("demo-files-summary")).toContainText("3 of 4 enabled");
  });

  test("files tab: the sr-only file input adds files too", async ({ page }) => {
    await openDemo(page, "?tab=addons");
    await page.getByLabel("Choose files to add").setInputFiles({ name: "picked.jar", mimeType: "application/java-archive", buffer: Buffer.alloc(4096) });
    await expect(page.getByTestId("demo-files").locator("li", { hasText: "picked.jar" })).toHaveCount(1);
    await expect(page.getByTestId("demo-files-summary")).toContainText("4 of 5 enabled");
  });

  test("packs tab: a dropped .zip shows the preview and the nothing-uploaded line; a non-zip is rejected; highlight toggles", async ({ page }) => {
    await openDemo(page, "?tab=packs");
    const writes = watchWrites(page);
    const url = page.url();
    const zone = page.getByTestId("demo-dropzone");
    await expect(zone).toContainText(/nothing is uploaded/i);

    await dragFile(page, "demo-dropzone", { name: "test-pack.zip", size: 4096, type: "application/zip" }, ["dragenter", "dragover"]);
    await expect(zone).toHaveClass(/border-indigo-300\/60/);
    await dragFile(page, "demo-dropzone", { name: "test-pack.zip", size: 4096, type: "application/zip" }, ["dragleave"]);
    await expect(zone).not.toHaveClass(/border-indigo-300\/60/);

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
        await page.locator(`#demo-tab-${id}`).tap();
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
   * Thresholds used: 44px for everything else (tabs, switches, power buttons, swatches, links, `tab-pill`s, the copy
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
        await page.locator(`#demo-tab-${id}`).tap();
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
        // Not vacuous: banner Reset+Deploy, 6 tabs, copy button and 3 power buttons are always visible.
        expect(res.count, `audited controls on ${id}`).toBeGreaterThanOrEqual(11);
        expect(res.banner, `banner Reset and Deploy (min-h-11!) audited on ${id}`).toBe(true);
        tabsSeen++;
        summary.push(`${id}: n=${res.count} min=${JSON.stringify(res.min)}`);
        small.push(...res.out.map((f) => `${id}: ${f}`));
      }
      test.info().annotations.push({ type: "touch-audit", description: summary.join("\n") });
      expect(tabsSeen, "all six tabs audited").toBe(TABS.length);
      // Known inconsistency: unlayered `@media (pointer: coarse) { .btn-sm { min-height: 2.5rem } }` beats `min-h-11`, hence 40px for .btn-sm.
      expect(small, "controls below the touch-target threshold").toEqual([]);
    });
  }
});
