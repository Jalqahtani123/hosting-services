/**
 * Files tab uploads in a real browser, bytes verified on disk. Needs the app with test fixtures (prisma/seed-test.ts) and
 * SERVERS_DATA_DIR pointing at the same folder the app uses (the fixture "DriftPVP Practice" server keeps its files on disk):
 *   SERVERS_DATA_DIR=/path/to/servers E2E_BASE_URL=http://localhost:3080 npx playwright test -c e2e/playwright.config.ts e2e/file-upload.spec.ts
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BASE, CREDS, expect, login, prisma, test } from "./fixtures";

test.setTimeout(180_000);
test.describe.configure({ mode: "serial" });

let serverId = "";
let dataDir = "";

test.beforeAll(async () => {
  const root = process.env.SERVERS_DATA_DIR;
  expect(root, "SERVERS_DATA_DIR must point at the app's servers folder").toBeTruthy();
  const s = await prisma.server.findFirstOrThrow({ where: { name: "DriftPVP Practice" } });
  serverId = s.id;
  dataDir = path.join(root!, s.slug ? `customer_${s.slug}` : s.id);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.rmSync(path.join(dataDir, "plugins"), { recursive: true, force: true });
});
test.afterAll(() => prisma.$disconnect());

async function openFiles(page: import("@playwright/test").Page) {
  await login(page, CREDS.player[0], CREDS.player[1]);
  await page.goto(`${BASE}/dashboard/servers/${serverId}?tool=files`);
  await expect(page.getByTestId("file-dropzone")).toBeVisible();
}

const listed = (page: import("@playwright/test").Page, name: string) => page.locator("table").getByText(name, { exact: true });
const sha = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");

test("file chooser upload: appears after reload and the bytes are on disk", async ({ page }) => {
  await openFiles(page);
  const jar = crypto.randomBytes(300_000);
  await page.locator('input[type="file"]').setInputFiles([
    { name: "Example.jar", mimeType: "application/java-archive", buffer: jar },
    { name: "config.yml", mimeType: "text/yaml", buffer: Buffer.from("a: 1\n") },
  ]);
  await expect(page.getByText(/Uploaded 2 files/).first()).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(listed(page, "Example.jar")).toBeVisible();
  await expect(listed(page, "config.yml")).toBeVisible();
  expect(sha(fs.readFileSync(path.join(dataDir, "Example.jar")))).toBe(sha(jar));
  expect(fs.readFileSync(path.join(dataDir, "config.yml"), "utf8")).toBe("a: 1\n");
});

test("uploading the same name again says it replaced the file", async ({ page }) => {
  await openFiles(page);
  await page.locator('input[type="file"]').setInputFiles({ name: "config.yml", mimeType: "text/yaml", buffer: Buffer.from("a: 2\n") });
  await expect(page.getByText(/Replaced config\.yml/).first()).toBeVisible({ timeout: 30_000 });
  expect(fs.readFileSync(path.join(dataDir, "config.yml"), "utf8")).toBe("a: 2\n");
});

test("drag and drop of a file lands on disk", async ({ page }) => {
  await openFiles(page);
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([1, 2, 3, 4, 5])], "dropped.dat"));
    const zone = document.querySelector('[data-testid="file-dropzone"]')!;
    zone.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
    zone.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.getByText(/Uploaded dropped\.dat/).first()).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(listed(page, "dropped.dat")).toBeVisible();
  expect([...fs.readFileSync(path.join(dataDir, "dropped.dat"))]).toEqual([1, 2, 3, 4, 5]);
});

test("a file over 50 MB goes up in chunks with real progress and the exact bytes arrive", async ({ page }) => {
  await openFiles(page);
  const big = crypto.randomBytes(52 * 1024 * 1024);
  const bigPath = path.join(os.tmpdir(), `e2e-upload-${process.pid}`, "Big-World.jar");
  fs.mkdirSync(path.dirname(bigPath), { recursive: true });
  fs.writeFileSync(bigPath, big);
  const chunkCalls: string[] = [];
  page.on("request", (r) => r.url().includes("/files/upload/chunk") && chunkCalls.push(r.method()));
  await page.locator('input[type="file"]').setInputFiles(bigPath); // by path: Playwright refuses in-memory buffers over 50 MB
  await expect(page.getByText(/Uploaded Big-World\.jar/).first()).toBeVisible({ timeout: 150_000 });
  expect(chunkCalls.filter((m) => m === "PUT").length).toBeGreaterThanOrEqual(7);
  await page.reload();
  await expect(listed(page, "Big-World.jar")).toBeVisible();
  expect(sha(fs.readFileSync(path.join(dataDir, "Big-World.jar")))).toBe(sha(big));
  fs.rmSync(path.dirname(bigPath), { recursive: true, force: true });
});

test("a proxy HTML 413 shows a human message, not a stuck row", async ({ page, consoleErrors }) => {
  await page.setViewportSize({ width: 390, height: 844 }); // phone layout: the error row must not overflow
  await openFiles(page);
  await page.route("**/files/upload", (route) => route.fulfill({ status: 413, contentType: "text/html", body: "<html><body>413 Request Entity Too Large</body></html>" }));
  await page.locator('input[type="file"]').setInputFiles({ name: "x.jar", mimeType: "application/java-archive", buffer: Buffer.from("x") });
  const row = page.getByTestId("upload-row");
  await expect(row).toHaveAttribute("data-state", "error");
  await expect(row).toContainText(/Too large for one browser upload/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  consoleErrors.length = 0; // the browser logs the faked 413 itself; that is the point of this test
});
