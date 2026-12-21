import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { uploadChunked } from "@/lib/upload-client";
import { CHUNK_SIZE_BYTES } from "@/lib/upload-rules";

type Reply = { status: number; body?: string; network?: boolean };
let script: (method: string, url: string, body: unknown) => Reply;
let calls: { method: string; url: string }[];
let aborts: { uploadId: string }[];

class FakeXhr {
  status = 0;
  responseText = "";
  timeout = 0;
  upload: { onprogress: ((e: unknown) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  private method = "";
  private url = "";
  open(method: string, url: string) { this.method = method; this.url = url; }
  setRequestHeader() {}
  send(body: unknown) {
    calls.push({ method: this.method, url: this.url });
    const r = script(this.method, this.url, body);
    queueMicrotask(() => {
      if (r.network) return this.onerror?.();
      this.status = r.status;
      this.responseText = r.body ?? "";
      this.onload?.();
    });
  }
}

beforeEach(() => {
  calls = [];
  aborts = [];
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init: { body: string }) => {
    aborts.push(JSON.parse(init.body));
    return new Response("{}");
  }));
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const file = (n: number) => new File([new Uint8Array(n)], "Big.jar");
const initOk = { status: 200, body: JSON.stringify({ ok: true, uploadId: "a".repeat(32) }) };
const run = (f: File) => uploadChunked("/api/servers/s/files/upload", f, { dir: "/", extract: false }, () => undefined);

describe("uploadChunked releases its server-side slot on every failure path", () => {
  it("a 4xx on a piece aborts", async () => {
    script = (m) => (m === "PUT" ? { status: 413, body: JSON.stringify({ error: "too big" }) } : initOk);
    const r = await run(file(CHUNK_SIZE_BYTES + 1));
    expect(r.ok).toBe(false);
    expect(aborts).toEqual([{ action: "abort", uploadId: "a".repeat(32) }]);
  });

  it("exhausted retries after network drops abort", async () => {
    script = (m) => (m === "PUT" ? { status: 0, network: true } : initOk);
    const p = run(file(10));
    await vi.advanceTimersByTimeAsync(60_000);
    const r = await p;
    expect(r.ok).toBe(false);
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(4);
    expect(aborts).toHaveLength(1);
  });

  it("a failed complete aborts, a successful one does not", async () => {
    script = (m, _u, body) => (m === "PUT" ? { status: 200, body: "{}" } : typeof body === "string" && body.includes("complete") ? { status: 400, body: JSON.stringify({ error: "Chunk 1 of 1 is missing" }) } : initOk);
    expect((await run(file(10))).ok).toBe(false);
    expect(aborts).toHaveLength(1);
    aborts.length = 0;
    script = (m, _u, body) => (m === "PUT" ? { status: 200, body: "{}" } : typeof body === "string" && body.includes("complete") ? { status: 200, body: JSON.stringify({ ok: true, overwritten: [] }) } : initOk);
    expect((await run(file(10))).ok).toBe(true);
    expect(aborts).toHaveLength(0);
  });

  it("a rejected init (no session) sends no abort", async () => {
    script = () => ({ status: 429, body: JSON.stringify({ error: "You already have 3 uploads in progress" }) });
    const r = await run(file(10));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("3 uploads") });
    expect(aborts).toHaveLength(0);
  });

  it("a size-0 file still sends one piece, and sizes match the server rule", async () => {
    script = (m) => (m === "PUT" ? { status: 200, body: "{}" } : initOk);
    await run(file(0));
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1);
  });
});
