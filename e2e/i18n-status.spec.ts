import { BASE, expect, test } from "./fixtures";

const AR = { name: "lang", value: "ar", url: BASE };
const ENGLISH = ["Community servers", "No public servers yet", "Press the button to test", "Servers that opt in", "Players online"];

test("/status in Arabic has no English strings and no overflow at 390", async ({ page, context }) => {
  await context.addCookies([AR]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE + "/status");
  await expect(page.getByTestId("public-servers").getByRole("heading", { level: 2 })).toHaveText("سيرفرات المجتمع");
  const body = await page.locator("body").innerText();
  for (const s of ENGLISH) expect(body).not.toContain(s);
  await expect(page.getByTestId("ping-tester")).toContainText("اضغط الزر لبدء الاختبار");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});

test("/configure shows the built-in catalog note in Arabic", async ({ page, context }) => {
  await context.addCookies([AR]);
  // the note is fetched client-side from the catalog API, so serve the static-fallback payload
  await page.route("**/api/catalog/versions**", (r) =>
    r.fulfill({
      json: {
        software: "PAPER",
        versions: [{ id: "1.21.4", channel: "stable" }],
        defaultVersion: "1.21.4",
        state: "static",
        fetchedAt: null,
        note: "The live version list is unavailable, showing the built-in list. Newer releases may be missing.",
      },
    }),
  );
  await page.goto(BASE + "/configure");
  await expect(page.getByTestId("catalog-note").first()).toContainText("قائمة الإصدارات المباشرة غير متاحة");
});

test("<bdi> isolates English text inside an RTL block (so the trailing '?' stays at its end)", async ({ page, context }) => {
  await context.addCookies([AR]);
  await page.goto(BASE + "/");
  await page.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend", '<p dir="rtl"><bdi id="bdi-fixture">Hello?</bdi></p>');
  });
  const fx = await page.locator("#bdi-fixture").evaluate((el) => ({ d: getComputedStyle(el).direction, u: getComputedStyle(el).unicodeBidi }));
  expect(fx).toEqual({ d: "ltr", u: "isolate" });
  const faq = page.locator("button[aria-controls^='faq-panel-'] bdi");
  expect(await faq.count()).toBeGreaterThan(0);
  for (const u of await faq.evaluateAll((els) => els.map((el) => getComputedStyle(el).unicodeBidi))) expect(u).toBe("isolate");
});
