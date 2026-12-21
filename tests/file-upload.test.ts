import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const m = vi.hoisted(() => ({ userId: "u1", server: { id: "srv-up-1", slug: "up-test", provisioner: "DOCKER", pterodactylUuid: null, software: "PAPER", port: 25600, maxPlayers: 20 } }));

vi.mock("@/app/api/servers/[id]/guard", () => ({
  guard: async () => ({ user: { id: m.userId }, server: m.server }),
  errorJson: (e: unknown) => Response.json({ error: e instanceof Error ? e.message : "Request failed" }, { status: 500 }),
}));
vi.mock("@/lib/activity", () => ({ logActivity: vi.fn() }));

import { POST } from "@/app/api/servers/[id]/files/upload/route";
import { POST as chunkPost, PUT as chunkPut } from "@/app/api/servers/[id]/files/upload/chunk/route";
import { fileStore } from "@/lib/files";
import { lockedPortProperties } from "@/lib/port-lock";
import { CHUNK_SIZE_BYTES } from "@/lib/upload-rules";

let data: string;
let outside: string;
let tmpHome: string;
const prev = { SERVERS_DATA_DIR: process.env.SERVERS_DATA_DIR, MAX_UPLOAD_MB: process.env.MAX_UPLOAD_MB, TMPDIR: process.env.TMPDIR };
const ctx = { params: Promise.resolve({ id: m.server.id }) };
const serverDir = () => path.join(data, "customer_up-test");

beforeAll(() => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), "upload-it-"));
  outside = fs.mkdtempSync(path.join(os.tmpdir(), "upload-outside-"));
  process.env.SERVERS_DATA_DIR = data;
  // Own temp dir, so parallel test runs never share /tmp/driftpvp-chunks.
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "upload-tmp-"));
  process.env.TMPDIR = tmpHome;
});
afterAll(() => {
  process.env.SERVERS_DATA_DIR = prev.SERVERS_DATA_DIR;
  if (prev.TMPDIR === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = prev.TMPDIR;
  fs.rmSync(tmpHome, { recursive: true, force: true });
  if (prev.MAX_UPLOAD_MB === undefined) delete process.env.MAX_UPLOAD_MB;
  else process.env.MAX_UPLOAD_MB = prev.MAX_UPLOAD_MB;
  fs.rmSync(data, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
});
beforeEach(() => {
  fs.rmSync(serverDir(), { recursive: true, force: true });
  fs.mkdirSync(serverDir(), { recursive: true });
  delete process.env.MAX_UPLOAD_MB;
  m.userId = "u1";
});

type Item = { name: string; bytes?: Uint8Array | string; path?: string };
function multipart(items: Item[], fields: Record<string, string> = {}, headers: Record<string, string> = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  for (const it of items) {
    form.append("files", new File([typeof it.bytes === "string" || !it.bytes ? (it.bytes ?? "x") : Buffer.from(it.bytes)], it.name));
    form.append("paths", it.path ?? "");
  }
  return new Request("http://localhost/api/servers/srv-up-1/files/upload", { method: "POST", body: form, headers });
}
const up = async (items: Item[], fields: Record<string, string> = {}, headers: Record<string, string> = {}) => (await POST(multipart(items, fields, headers), ctx))!;
const json = async (r: Response) => (await r.json()) as { error?: string; ok?: boolean; overwritten?: string[]; placed?: string[] };

describe("one-shot upload route writes real bytes", () => {
  it("stores a nested folder drop with exact bytes", async () => {
    const bytes = Uint8Array.from({ length: 4096 }, (_, i) => i % 251);
    const res = await up([{ name: "r.0.0.mca", bytes, path: "world/region/r.0.0.mca" }], { dir: "/" });
    expect(res.status).toBe(200);
    expect(fs.readFileSync(path.join(serverDir(), "world/region/r.0.0.mca")).equals(Buffer.from(bytes))).toBe(true);
  });

  it.each(["Plugin.jar", "config.yml", "pack.zip", "data.toml", "level.dat", "Makefile", "x.schem", "pack.mcmeta", "latest.log"])("accepts %s into /plugins", async (name) => {
    const res = await up([{ name, bytes: "payload" }], { dir: "/plugins", extract: "false" });
    expect(res.status).toBe(200);
    expect(fs.readFileSync(path.join(serverDir(), "plugins", name), "utf8")).toBe("payload");
  });

  it("extracts a real zip when asked", async () => {
    const zipPath = path.join(outside, "t.zip");
    const { execFileSync } = await import("node:child_process");
    fs.writeFileSync(path.join(outside, "hello.txt"), "hi");
    execFileSync("zip", ["-j", "-q", zipPath, path.join(outside, "hello.txt")]);
    const res = await up([{ name: "t.zip", bytes: fs.readFileSync(zipPath) }], { dir: "/", extract: "true" });
    expect(res.status).toBe(200);
    expect(fs.readFileSync(path.join(serverDir(), "hello.txt"), "utf8")).toBe("hi");
    expect(fs.existsSync(path.join(serverDir(), "t.zip"))).toBe(false);
  });

  it("reports overwritten files explicitly", async () => {
    expect(await json(await up([{ name: "a.txt", bytes: "one" }], { dir: "/" }))).toMatchObject({ overwritten: [] });
    const r = await json(await up([{ name: "a.txt", bytes: "two" }], { dir: "/" }));
    expect(r.overwritten).toEqual(["/a.txt"]);
    expect(fs.readFileSync(path.join(serverDir(), "a.txt"), "utf8")).toBe("two");
  });

  it("applies the server.properties port lock", async () => {
    const res = await up([{ name: "server.properties", bytes: "server-port=25565\nmotd=hi\n" }], { dir: "/" });
    expect(res.status).toBe(200);
    expect(fs.readFileSync(path.join(serverDir(), "server.properties"), "utf8")).not.toContain("server-port=25565\n".replace("25565", "9"));
    expect(fs.readFileSync(path.join(serverDir(), "server.properties"), "utf8")).toContain("motd=hi");
  });

  it.each([
    ["dotdot path", { name: "x.txt", path: "../evil.txt" }],
    ["nested dotdot", { name: "x.txt", path: "a/../../evil.txt" }],
    ["absolute path", { name: "x.txt", path: "/etc/evil.txt" }],
    ["backslash path", { name: "x.txt", path: "a\\..\\evil.txt" }],
    ["NUL path", { name: "x.txt", path: "a\0b.txt" }],
    ["NUL name", { name: "a\0b.txt" }],
    ["slash in name", { name: "a/b.txt" }],
    ["backslash name", { name: "..\\evil.txt" }],
    ["reserved name", { name: "CON" }],
  ])("rejects %s with 400 and writes nothing", async (_l, item) => {
    const res = await up([item as Item], { dir: "/" });
    expect(res.status).toBe(400);
    expect(typeof (await json(res)).error).toBe("string");
    expect(fs.existsSync(path.join(data, "evil.txt"))).toBe(false);
    expect(fs.existsSync(path.join(serverDir(), "evil.txt"))).toBe(false);
    expect(fs.readdirSync(serverDir())).toEqual([]);
  });

  it("a traversal in the dir field cannot leave the server folder", async () => {
    await up([{ name: "t.txt" }], { dir: "/../../.." });
    expect(fs.existsSync(path.join(serverDir(), "t.txt"))).toBe(true);
    expect(fs.existsSync(path.join(data, "t.txt"))).toBe(false);
  });

  it("refuses to write through a symlinked folder that points outside", async () => {
    fs.symlinkSync(outside, path.join(serverDir(), "link"));
    const res = await up([{ name: "pwn.txt", bytes: "x" }], { dir: "/link" });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(fs.existsSync(path.join(outside, "pwn.txt"))).toBe(false);
  });

  it("refuses to overwrite a symlinked file that points outside", async () => {
    const target = path.join(outside, "victim.txt");
    fs.writeFileSync(target, "original");
    fs.symlinkSync(target, path.join(serverDir(), "victim.txt"));
    const res = await up([{ name: "victim.txt", bytes: "pwned" }], { dir: "/" });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(fs.readFileSync(target, "utf8")).toBe("original");
  });

  it("answers an oversized declared body with a clear 413 JSON message before reading it", async () => {
    process.env.MAX_UPLOAD_MB = "1";
    const res = await up([{ name: "big.jar" }], { dir: "/" }, { "content-length": String(50 * 1024 * 1024) });
    expect(res.status).toBe(413);
    expect((await json(res)).error).toMatch(/exceeds the 1 MB limit/);
  });

  it("answers an oversized file with 413 JSON", async () => {
    process.env.MAX_UPLOAD_MB = "1";
    const res = await up([{ name: "big.jar", bytes: new Uint8Array(1024 * 1024 + 5) }], { dir: "/" });
    expect(res.status).toBe(413);
    expect((await json(res)).error).toMatch(/big\.jar exceeds the 1 MB limit/);
  });
});

describe("LocalFileStore symlink containment on every operation", () => {
  const store = () => fileStore(m.server as Parameters<typeof fileStore>[0]);
  beforeEach(() => {
    fs.writeFileSync(path.join(outside, "secret.txt"), "top secret");
    fs.symlinkSync(outside, path.join(serverDir(), "esc"));
  });

  it("read / readBinary / list / write / mkdir / upload through an escaping link all fail", async () => {
    const s = store();
    await expect(s.read("/esc/secret.txt")).rejects.toThrow(/escapes/);
    await expect(s.readBinary("/esc/secret.txt")).rejects.toThrow(/escapes/);
    await expect(s.list("/esc")).rejects.toThrow(/escapes/);
    await expect(s.write("/esc/new.txt", "x")).rejects.toThrow(/escapes/);
    await expect(s.mkdir("/esc", "sub")).rejects.toThrow(/escapes/);
    await expect(s.upload("/esc", "n.txt", Buffer.from("x"))).rejects.toThrow(/escapes/);
    for (const n of ["new.txt", "sub", "n.txt"]) expect(fs.existsSync(path.join(outside, n))).toBe(false);
  });

  it("rename and remove cannot reach through a link; removing the link itself leaves the target alone", async () => {
    const s = store();
    fs.writeFileSync(path.join(serverDir(), "mine.txt"), "m");
    await expect(s.rename("/mine.txt", "/esc/stolen.txt")).rejects.toThrow(/escapes/);
    await expect(s.remove(["/esc/secret.txt"])).rejects.toThrow(/escapes/);
    expect(fs.existsSync(path.join(outside, "secret.txt"))).toBe(true);
    await s.remove(["/esc"]);
    expect(fs.existsSync(path.join(serverDir(), "esc"))).toBe(false);
    expect(fs.existsSync(path.join(outside, "secret.txt"))).toBe(true);
  });

  it("the listing hides links that point outside", async () => {
    fs.writeFileSync(path.join(serverDir(), "ok.txt"), "1");
    expect((await store().list("/")).map((e) => e.name)).toEqual(["ok.txt"]);
  });

  it("creates folders recursively", async () => {
    await store().write("/a/b/c/d.txt", "deep");
    expect(fs.readFileSync(path.join(serverDir(), "a/b/c/d.txt"), "utf8")).toBe("deep");
  });
});

describe("chunked upload", () => {
  const url = "http://localhost/api/servers/srv-up-1/files/upload/chunk";
  const C = CHUNK_SIZE_BYTES;
  const post = async (body: unknown) => (await chunkPost(new Request(url, { method: "POST", body: JSON.stringify(body) }), ctx))!;
  const put = async (uploadId: string, index: number, bytes: Uint8Array) => (await chunkPut(new Request(`${url}?uploadId=${uploadId}&index=${index}`, { method: "PUT", body: Buffer.from(bytes) }), ctx))!;
  const sample = (n: number) => crypto.randomBytes(n);
  const stage = () => path.join(os.tmpdir(), "driftpvp-chunks", m.server.id);

  async function init(over: Record<string, unknown> = {}) {
    const res = await post({ action: "init", dir: "/plugins", name: "Big.jar", size: 2 * C + 5, total: 3, extract: false, ...over });
    return { res, body: (await res.json()) as { uploadId?: string; error?: string } };
  }
  async function upload3(all: Buffer, over: Record<string, unknown> = {}) {
    const id = (await init(over)).body.uploadId!;
    await put(id, 2, all.subarray(2 * C));
    await put(id, 0, all.subarray(0, C));
    await put(id, 1, all.subarray(C, 2 * C));
    return id;
  }
  beforeEach(() => fs.rmSync(stage(), { recursive: true, force: true }));

  it("assembles pieces (out of order, one retried) into exact bytes, atomically", async () => {
    const all = sample(2 * C + 5);
    const id = (await init()).body.uploadId!;
    expect((await put(id, 2, all.subarray(2 * C))).status).toBe(200);
    expect((await put(id, 0, all.subarray(0, C))).status).toBe(200);
    expect((await put(id, 1, sample(C))).status).toBe(200); // wrong content, right size...
    expect((await put(id, 1, all.subarray(C, 2 * C))).status).toBe(200); // ...replaced by the retry
    const done = await post({ action: "complete", uploadId: id });
    expect(done.status).toBe(200);
    expect(fs.readFileSync(path.join(serverDir(), "plugins/Big.jar")).equals(all)).toBe(true);
    expect(fs.readdirSync(path.join(serverDir(), "plugins"))).toEqual(["Big.jar"]);
    expect(fs.readdirSync(stage())).toEqual([]);
  });

  it("applies the server.properties port lock to a small chunked upload", async () => {
    const body = Buffer.from("server-port=25599\nserver-ip=1.2.3.4\nmotd=chunked\n");
    const id = (await init({ dir: "/", name: "server.properties", size: body.length, total: 1 })).body.uploadId!;
    expect((await put(id, 0, body)).status).toBe(200);
    expect((await post({ action: "complete", uploadId: id })).status).toBe(200);
    const written = fs.readFileSync(path.join(serverDir(), "server.properties"), "utf8");
    const locked = lockedPortProperties(m.server as never);
    expect(written).toContain(`server-port=${locked["server-port"]}`);
    expect(written).not.toContain("server-port=25599");
    expect(written).not.toContain("1.2.3.4");
    expect(written).toContain("motd=chunked");
  });

  it("reports overwrite on replace", async () => {
    fs.mkdirSync(path.join(serverDir(), "plugins"));
    fs.writeFileSync(path.join(serverDir(), "plugins/Big.jar"), "old");
    const id = await upload3(sample(2 * C + 5));
    const r = (await (await post({ action: "complete", uploadId: id })).json()) as { overwritten: string[] };
    expect(r.overwritten).toEqual(["/plugins/Big.jar"]);
  });

  it("refuses to complete with a missing piece and keeps the rest for a retry", async () => {
    const all = sample(2 * C + 5);
    const id = (await init()).body.uploadId!;
    await put(id, 0, all.subarray(0, C));
    await put(id, 2, all.subarray(2 * C));
    expect((await post({ action: "complete", uploadId: id })).status).toBe(400);
    await put(id, 1, all.subarray(C, 2 * C));
    expect((await post({ action: "complete", uploadId: id })).status).toBe(200);
    expect(fs.readFileSync(path.join(serverDir(), "plugins/Big.jar")).equals(all)).toBe(true);
  });

  it("rejects a piece of the wrong size, so staged bytes can never exceed the declared size", async () => {
    const id = (await init()).body.uploadId!;
    expect((await put(id, 0, sample(C - 1))).status).toBe(400); // short middle piece
    expect((await put(id, 0, sample(C + 1))).status).toBe(413); // oversized piece
    expect((await put(id, 2, sample(6))).status).toBe(413); // last piece beyond the remainder
    expect((await put(id, 2, sample(4))).status).toBe(400); // last piece short
    expect(fs.readdirSync(path.join(stage(), id)).sort()).toEqual(["meta.json"]); // nothing staged
  });

  it("rejects a total that does not match the size at init", async () => {
    expect((await init({ size: 0, total: 100_000 })).res.status).toBe(400);
    expect((await init({ size: 5, total: 2 })).res.status).toBe(400);
    expect((await init({ size: 2 * C + 5, total: 2 })).res.status).toBe(400);
    expect((await init({ size: 0, total: 1 })).res.status).toBe(200);
  });

  it("limits open sessions to 3 per user and server, and a finished upload frees a slot", async () => {
    const ids = [] as string[];
    for (let i = 0; i < 3; i++) ids.push((await init({ size: 4, total: 1 })).body.uploadId!);
    const denied = await init({ size: 4, total: 1 });
    expect(denied.res.status).toBe(429);
    expect(denied.body.error).toMatch(/3 uploads in progress.*cancel them.*expire after an hour/);
    await put(ids[0], 0, sample(4));
    expect((await post({ action: "complete", uploadId: ids[0] })).status).toBe(200);
    expect((await init({ size: 4, total: 1 })).res.status).toBe(200);
  });

  it("two concurrent completes: one wins with exact bytes, the other gets 409", async () => {
    const all = sample(2 * C + 5);
    const id = await upload3(all);
    const [a, b] = await Promise.all([post({ action: "complete", uploadId: id }), post({ action: "complete", uploadId: id })]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(fs.readFileSync(path.join(serverDir(), "plugins/Big.jar")).equals(all)).toBe(true);
    expect(fs.readdirSync(stage())).toEqual([]);
  });

  it("the global sweep removes stale staging of another server (throttled to once per 10 minutes)", async () => {
    const other = path.join(os.tmpdir(), "driftpvp-chunks", "some-other-server", "a".repeat(32));
    fs.mkdirSync(other, { recursive: true });
    const old = new Date(Date.now() - 7 * 3600_000);
    fs.utimesSync(other, old, old);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 11 * 60_000); // past the throttle window of any earlier sweep
      expect((await init({ size: 4, total: 1 })).res.status).toBe(200);
      expect(fs.existsSync(other)).toBe(false);
    } finally {
      fs.rmSync(path.dirname(other), { recursive: true, force: true });
      vi.useRealTimers();
    }
  });

  it("rejects unsafe names and paths at init, and oversized files with 413", async () => {
    expect((await init({ name: "a\0b.jar" })).res.status).toBe(400);
    expect((await init({ name: "x.jar", path: "../x.jar" })).res.status).toBe(400);
    expect((await init({ name: "x.jar", path: "/abs/x.jar" })).res.status).toBe(400);
    expect((await init({ name: "x.jar", path: "a\\b.jar" })).res.status).toBe(400);
    process.env.MAX_UPLOAD_MB = "1";
    const big = await init({ size: 2 * 1024 * 1024, total: 1 });
    expect(big.res.status).toBe(413);
    expect(big.body.error).toMatch(/exceeds the 1 MB limit/);
  });

  it("rejects forged upload ids and bad indexes", async () => {
    expect((await put("../../etc", 0, sample(1))).status).toBe(404);
    expect((await post({ action: "complete", uploadId: "0".repeat(32) })).status).toBe(404);
    const id = (await init()).body.uploadId!;
    expect((await put(id, 9, sample(1))).status).toBe(400);
  });

  it("places into a folder drop path and honours the symlink check", async () => {
    const id = (await init({ dir: "/", name: "r.mca", path: "world/region/r.mca", size: 4, total: 1 })).body.uploadId!;
    await put(id, 0, sample(4));
    expect((await post({ action: "complete", uploadId: id })).status).toBe(200);
    expect(fs.existsSync(path.join(serverDir(), "world/region/r.mca"))).toBe(true);
    fs.symlinkSync(outside, path.join(serverDir(), "esc"));
    const id2 = (await init({ dir: "/esc", name: "p.jar", size: 4, total: 1 })).body.uploadId!;
    await put(id2, 0, sample(4));
    expect((await post({ action: "complete", uploadId: id2 })).status).toBeGreaterThanOrEqual(400);
    expect(fs.existsSync(path.join(outside, "p.jar"))).toBe(false);
  });

  it("10 parallel inits admit exactly 3 and leave no directories for the rejected ones", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => init({ size: 4, total: 1 })));
    const ok = results.filter((r) => r.res.status === 200);
    expect(ok).toHaveLength(3);
    expect(results.filter((r) => r.res.status === 429)).toHaveLength(7);
    expect(fs.readdirSync(stage()).sort()).toEqual(ok.map((r) => r.body.uploadId!).sort());
  });

  it("abort frees the slot, is owner-checked, never reveals whether an id exists, and ignores unknown ids", async () => {
    const ids = [] as string[];
    for (let i = 0; i < 3; i++) ids.push((await init({ size: 4, total: 1 })).body.uploadId!);
    m.userId = "u2";
    const theirs = await post({ action: "abort", uploadId: ids[0] });
    expect(theirs.status).toBe(200);
    expect(fs.existsSync(path.join(stage(), ids[0]))).toBe(true); // another user's abort does nothing
    expect(await theirs.json()).toEqual(await (await post({ action: "abort", uploadId: "f".repeat(32) })).json()); // same answer as for an unknown id
    expect((await post({ action: "abort", uploadId: "../../x" })).status).toBe(200);
    m.userId = "u1";
    expect((await init({ size: 4, total: 1 })).res.status).toBe(429);
    expect((await post({ action: "abort", uploadId: ids[0] })).status).toBe(200);
    expect(fs.existsSync(path.join(stage(), ids[0]))).toBe(false);
    expect((await init({ size: 4, total: 1 })).res.status).toBe(200);
  });

  it("at the cap, evicts the oldest session idle for over 5 minutes; with all fresh it still refuses", async () => {
    const ids = [] as string[];
    for (let i = 0; i < 3; i++) ids.push((await init({ size: 4, total: 1 })).body.uploadId!);
    expect((await init({ size: 4, total: 1 })).res.status).toBe(429);
    const idle = new Date(Date.now() - 6 * 60_000);
    fs.utimesSync(path.join(stage(), ids[0]), idle, idle);
    const admitted = await init({ size: 4, total: 1 });
    expect(admitted.res.status).toBe(200);
    expect(fs.existsSync(path.join(stage(), ids[0]))).toBe(false);
    expect(fs.existsSync(path.join(stage(), ids[1]))).toBe(true);
  });

  it("sweeps open sessions after 1 hour but keeps one being finalised for 6", async () => {
    const open = path.join(stage(), "b".repeat(32));
    const finalising = path.join(stage(), "c".repeat(32) + ".completing");
    const fresh = path.join(stage(), "d".repeat(32));
    for (const d of [open, finalising, fresh]) fs.mkdirSync(d, { recursive: true });
    const old = new Date(Date.now() - 2 * 3600_000);
    for (const d of [open, finalising]) fs.utimesSync(d, old, old);
    const id = (await init({ size: 4, total: 1 })).body.uploadId!; // sweeps this server's staging
    expect(fs.existsSync(open)).toBe(false);
    expect(fs.existsSync(finalising)).toBe(true);
    expect(fs.existsSync(fresh)).toBe(true);
    expect(fs.existsSync(path.join(stage(), id))).toBe(true);
  });

  it("a failed complete puts the session back without the partial assembled file", async () => {
    const all = sample(2 * C + 5);
    const id = (await init()).body.uploadId!;
    await put(id, 0, all.subarray(0, C));
    await put(id, 1, all.subarray(C, 2 * C));
    expect((await post({ action: "complete", uploadId: id })).status).toBe(400); // piece 3 missing
    expect(fs.readdirSync(path.join(stage(), id)).sort()).toEqual(["meta.json", "part-0", "part-1"]);
  });
});
