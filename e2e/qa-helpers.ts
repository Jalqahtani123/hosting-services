/** Shared helpers for the QA specs: clients for the harness fakes' /__test endpoints + layout assertions. */
import fs from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

export const DOCKER_URL = process.env.QA_DOCKER_URL ?? "http://127.0.0.1:23750";
export const CF_URL = process.env.QA_CLOUDFLARE_URL ?? "http://127.0.0.1:18787";
export const SMTP_URL = process.env.QA_SMTP_HTTP ?? "http://127.0.0.1:12526";
export const DISCORD_URL = process.env.QA_DISCORD_URL ?? "http://127.0.0.1:18788";
export const STRIPE_URL = "http://127.0.0.1:18789";
export const SERVERS_DIR = process.env.SERVERS_DATA_DIR ?? "";

export type FakeContainer = {
  id: string;
  name: string;
  image: string;
  status: string;
  running: boolean;
  env: string[];
  hostConfig: { NanoCpus: number; Memory: number; PortBindings: Record<string, { HostPort: string }[]>; Binds: string[] };
  dataDir: string | null;
  commands: string[];
};
export type CfRecord = { id: string; type: string; name: string; content?: string; ttl: number; proxied?: boolean; data?: { priority: number; weight: number; port: number; target: string } };
export type Mail = { from: string; to: string[]; subject: string; text: string };
export type Dm = { recipientId: string; content: string };

const getJson = async <T>(url: string): Promise<T> => (await fetch(url)).json() as Promise<T>;
export const fakeContainers = () => getJson<FakeContainer[]>(`${DOCKER_URL}/__test/containers`);
export const fakeRecords = () => getJson<CfRecord[]>(`${CF_URL}/__test/records`);
export const fakeMail = () => getJson<Mail[]>(`${SMTP_URL}/__test/mail`);
export const fakeDms = () => getJson<Dm[]>(`${DISCORD_URL}/__test/dms`);
export const fakeStripeSessions = () => getJson<{ id: string; amount: number }[]>(`${STRIPE_URL}/__test/sessions`);

/** Server List Ping straight against a host:port, the way a Minecraft client does it. */
export async function slp(port: number, host = "127.0.0.1"): Promise<{ max: number; online: number; motd: string; version: string }> {
  const net = await import("node:net");
  const varInt = (v: number) => {
    const out: number[] = [];
    do {
      let b = v & 0x7f;
      v >>>= 7;
      if (v) b |= 0x80;
      out.push(b);
    } while (v);
    return Buffer.from(out);
  };
  const frame = (b: Buffer) => Buffer.concat([varInt(b.length), b]);
  const str = (s: string) => Buffer.concat([varInt(Buffer.byteLength(s)), Buffer.from(s)]);
  const portBuf = Buffer.alloc(2);
  portBuf.writeUInt16BE(port);
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    let buf = Buffer.alloc(0);
    sock.setTimeout(5000, () => sock.destroy(new Error("SLP timeout")));
    sock.on("error", reject);
    sock.on("connect", () => sock.write(Buffer.concat([frame(Buffer.concat([varInt(0), varInt(767), str(host), portBuf, varInt(1)])), frame(varInt(0))])));
    sock.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      let i = 0;
      const readVar = () => {
        let v = 0;
        for (let k = 0; k < 5; k++) {
          const b = buf[i++];
          v |= (b & 0x7f) << (7 * k);
          if (!(b & 0x80)) return v;
        }
        return v;
      };
      const len = readVar();
      if (buf.length < i + len) return;
      readVar(); // packet id
      const sl = readVar();
      const j = JSON.parse(buf.subarray(i, i + sl).toString("utf8"));
      sock.destroy();
      resolve({ max: j.players.max, online: j.players.online, motd: typeof j.description === "string" ? j.description : j.description?.text ?? "", version: j.version?.name });
    });
  });
}

/** `scrollWidth <= innerWidth` plus the page h1 fully inside the viewport horizontally. */
export async function expectNoOverflow(page: Page, label = page.url()) {
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, iw: window.innerWidth }));
  expect(m.sw, `horizontal overflow on ${label} (scrollWidth ${m.sw} > innerWidth ${m.iw})`).toBeLessThanOrEqual(m.iw);
}

export async function expectNoOverlap(page: Page, selectors: string[], label = page.url()) {
  const boxes: { sel: string; x: number; y: number; w: number; h: number }[] = [];
  for (const sel of selectors) {
    const loc = page.locator(sel).first();
    if (!(await loc.count()) || !(await loc.isVisible())) continue;
    const b = await loc.boundingBox();
    if (b) boxes.push({ sel, x: b.x, y: b.y, w: b.width, h: b.height });
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const overlap = a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
      expect(overlap, `${a.sel} overlaps ${b.sel} on ${label}`).toBe(false);
    }
  }
}

export function readJsonSafe<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

export const serverDir = (slug: string) => path.join(SERVERS_DIR, `customer_${slug}`);

/** Buys a server through the real checkout UI (custom RAM slider, default 4 GB) as an already signed-in player. Returns its id. */
export async function buyServer(page: Page, base: string, name: string, subdomain: string): Promise<string> {
  await page.goto(`${base}/dashboard/deploy`);
  if (await page.getByTestId("package-cards").count()) await page.getByTestId("custom-ram-section").dispatchEvent("pointerdown");
  await page.getByTestId("server-name").fill(name);
  await expect(page.getByTestId("server-name-status")).toHaveAttribute("data-state", "ok");
  await page.getByTestId("address-subdomain").click();
  await page.getByTestId("subdomain-input").fill(subdomain);
  await expect(page.getByTestId("subdomain-status")).toHaveAttribute("data-state", "ok");
  await expect(page.getByTestId("deploy-button")).toHaveAttribute("data-state", "deploy");
  await page.getByTestId("deploy-button").click();
  await page.waitForURL(/\/dashboard\/servers\//, { timeout: 60_000 });
  return new URL(page.url()).pathname.split("/")[3];
}

export async function signIn(page: Page, base: string, email: string, password: string) {
  await page.goto(`${base}/login`);
  await page.fill("input[name=email]", email);
  await page.fill("input[name=password]", password);
  await page.click('button:has-text("Sign in")');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20_000 });
}

/** Every /admin page route in the source tree (dynamic segments are filled from `params`). */
export function adminRoutes(params: Record<string, string>): string[] {
  const root = path.join(process.cwd(), "src", "app", "admin");
  const out: string[] = [];
  const walk = (dir: string, rel: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(dir, e.name), `${rel}/${e.name}`);
      else if (e.name === "page.tsx") out.push(rel || "/");
    }
  };
  walk(root, "");
  return out.map((r) => `/admin${r === "/" ? "" : r}`.replace(/\[(\w+)\]/g, (_, k) => params[k] ?? "missing")).sort();
}
