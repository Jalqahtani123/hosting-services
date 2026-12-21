import { randomBytes } from "node:crypto";
import fsp from "node:fs/promises";
import { createReadStream, createWriteStream } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { fileStore } from "@/lib/files";
import { guard, errorJson } from "../../../guard";
import { ZipError } from "@/lib/zip-extract";
import { UploadError, maxUploadBytes, placeUpload, splitTarget } from "@/lib/upload-place";
import { CHUNK_SIZE_BYTES } from "@/lib/upload-rules";

export const dynamic = "force-dynamic";

/**
 * Chunked upload, so a file is never one giant request (Cloudflare Tunnel caps bodies at ~100 MB):
 *   POST {action:"init", dir, name, path?, size, total, extract}  -> {uploadId}
 *   PUT  ?uploadId=&index=  (raw bytes of one piece, streamed to disk; safe to retry)  -> {ok}
 *   POST {action:"complete", uploadId}  -> same body as the one-shot route
 * Pieces are staged in the OS temp dir, assembled by streaming, size-verified, then renamed into place.
 */

/** An open upload nobody has touched for an hour is abandoned; one being finalised (".completing") gets 6 hours. */
const STALE_OPEN_MS = 60 * 60 * 1000;
const STALE_COMPLETING_MS = 6 * 60 * 60 * 1000;
/** At the session cap, an open session idle this long is evicted to admit a new upload. */
const IDLE_EVICT_MS = 5 * 60 * 1000;
const ID_RE = /^[a-f0-9]{32}$/;

type Meta = { userId: string; dir: string; name: string; rel: string | null; size: number; total: number; extract: boolean; at: number };

const stageBase = () => path.join(os.tmpdir(), "driftpvp-chunks");
const stageRoot = (serverId: string) => path.join(stageBase(), serverId.replace(/[^\w-]/g, "_"));

/** Open sessions one user may hold per server; finished, aborted or abandoned sessions free their slot. */
const MAX_SESSIONS = 3;
const GLOBAL_SWEEP_EVERY_MS = 10 * 60 * 1000;
let lastGlobalSweep = 0;

/** Exact byte length piece `index` must have: every piece is CHUNK_SIZE_BYTES except the last, which is the remainder. */
const expectedPieceBytes = (meta: Pick<Meta, "size" | "total">, index: number) => (index < meta.total - 1 ? CHUNK_SIZE_BYTES : meta.size - (meta.total - 1) * CHUNK_SIZE_BYTES);

async function readMetaAt(dir: string, userId: string): Promise<Meta | null> {
  try {
    const meta = JSON.parse(await fsp.readFile(path.join(dir, "meta.json"), "utf8")) as Meta;
    return meta.userId === userId ? meta : null;
  } catch {
    return null;
  }
}

async function readMeta(serverId: string, uploadId: string, userId: string): Promise<Meta | null> {
  return ID_RE.test(uploadId) ? readMetaAt(path.join(stageRoot(serverId), uploadId), userId) : null;
}

/** Removes abandoned staging folders under `root`: open ones after 1 hour, ones being finalised after 6. */
async function sweepStale(root: string) {
  for (const name of await fsp.readdir(root).catch(() => [] as string[])) {
    const dir = path.join(root, name);
    const st = await fsp.stat(dir).catch(() => null);
    if (st && Date.now() - st.mtimeMs > (name.endsWith(".completing") ? STALE_COMPLETING_MS : STALE_OPEN_MS)) await fsp.rm(dir, { recursive: true, force: true });
  }
}

/** Sweeps every server's staging area, at most once per 10 minutes per process. */
async function sweepAll() {
  if (Date.now() - lastGlobalSweep < GLOBAL_SWEEP_EVERY_MS) return;
  lastGlobalSweep = Date.now();
  for (const name of await fsp.readdir(stageBase()).catch(() => [] as string[])) await sweepStale(path.join(stageBase(), name));
}

/** This user's open sessions on a server, oldest first (ties broken by id, so every racer sees the same order). */
async function listSessions(root: string, userId: string) {
  const out: { id: string; at: number; dir: string }[] = [];
  for (const name of await fsp.readdir(root).catch(() => [] as string[])) {
    if (!ID_RE.test(name)) continue;
    const meta = await readMetaAt(path.join(root, name), userId);
    if (meta) out.push({ id: name, at: meta.at, dir: path.join(root, name) });
  }
  return out.sort((x, y) => x.at - y.at || (x.id < y.id ? -1 : 1));
}

let lastStamp = 0;
/** Strictly increasing timestamp (ms), so two sessions never tie. */
const nextStamp = () => (lastStamp = Math.max(Date.now(), lastStamp + 1));

/** Serialises reserve+count per user and server inside this process (the on-disk ordering below covers the rest). */
const locks = new Map<string, Promise<unknown>>();
function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (locks.get(key) ?? Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => undefined);
  locks.set(key, tail);
  void tail.then(() => locks.get(key) === tail && locks.delete(key));
  return run;
}

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(id, "files");
  if ("error" in g) return g.error;
  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return bad("Invalid request");
    const root = stageRoot(id);

    if (body.action === "init") {
      const size = Number(body.size);
      const total = Number(body.total);
      const limit = maxUploadBytes();
      if (!Number.isInteger(size) || size < 0 || !Number.isInteger(total) || total < 1 || total > 100_000) return bad("Invalid upload size");
      if (size > limit) return bad(`${String(body.name)} exceeds the ${Math.round(limit / 1024 / 1024)} MB limit`, 413);
      if (total !== Math.max(1, Math.ceil(size / CHUNK_SIZE_BYTES))) return bad("Invalid chunk count");
      const rel = typeof body.path === "string" && body.path ? body.path : null;
      const name = String(body.name ?? "");
      splitTarget(name, rel); // same name/path validation as the one-shot route, before anything is staged
      await sweepAll();
      await sweepStale(root);
      const uploadId = randomBytes(16).toString("hex");
      const meta: Meta = { userId: g.user.id, dir: String(body.dir ?? "/"), name, rel, size, total, extract: body.extract === true, at: 0 };
      const admitted = await withLock(`${g.user.id}:${id}`, async () => {
        meta.at = nextStamp(); // taken inside the lock, so admission order equals arrival order
        // Reserve first, then count: a session exists as soon as its meta.json is written, so parallel inits cannot all see room.
        await fsp.mkdir(path.join(root, uploadId), { recursive: true });
        await fsp.writeFile(path.join(root, uploadId, "meta.json"), JSON.stringify(meta));
        let sessions = await listSessions(root, g.user.id);
        // Over the cap: an older session nobody has touched for 5 minutes is abandoned, evict it instead of refusing.
        for (const old of sessions.slice(0, -1)) {
          if (sessions.length <= MAX_SESSIONS) break;
          const st = await fsp.stat(old.dir).catch(() => null);
          if (!st || Date.now() - st.mtimeMs > IDLE_EVICT_MS) {
            await fsp.rm(old.dir, { recursive: true, force: true });
            sessions = sessions.filter((x) => x !== old);
          }
        }
        if (sessions.slice(0, MAX_SESSIONS).some((x) => x.id === uploadId)) return true;
        await fsp.rm(path.join(root, uploadId), { recursive: true, force: true });
        return false;
      });
      if (!admitted) return bad(`You already have ${MAX_SESSIONS} uploads in progress for this server. Wait for them to finish or cancel them, abandoned ones expire after an hour.`, 429);
      return NextResponse.json({ ok: true, uploadId });
    }

    if (body.action === "abort") {
      const uploadId = String(body.uploadId ?? "");
      // Always ok: it never reveals whether an id exists or who owns it, and only the owner's session is removed.
      if (ID_RE.test(uploadId) && (await readMeta(id, uploadId, g.user.id))) await fsp.rm(path.join(root, uploadId), { recursive: true, force: true });
      return NextResponse.json({ ok: true });
    }

    if (body.action === "complete") {
      const uploadId = String(body.uploadId ?? "");
      if (!ID_RE.test(uploadId)) return bad("Upload session not found or expired, start the upload again", 404);
      await sweepStale(root);
      const open = path.join(root, uploadId);
      const work = `${open}.completing`;
      // Claim the session atomically: a second complete for the same upload cannot also get past this rename.
      try {
        await fsp.rename(open, work);
      } catch {
        return (await fsp.stat(work).then(() => true, () => false)) ? bad("This upload is already being finalised", 409) : bad("Upload session not found or expired, start the upload again", 404);
      }
      const meta = await readMetaAt(work, g.user.id);
      if (!meta) {
        await fsp.rename(work, open).catch(() => undefined);
        return bad("Upload session not found or expired, start the upload again", 404);
      }
      let keep = false; // an incomplete upload goes back to its open name so the client can resend the missing pieces
      try {
        const assembled = path.join(work, "assembled");
        const out = createWriteStream(assembled);
        let written = 0;
        for (let i = 0; i < meta.total; i++) {
          const part = path.join(work, `part-${i}`);
          if (!(await fsp.stat(part).then((st) => st.isFile(), () => false))) {
            keep = true;
            out.destroy();
            return bad(`Chunk ${i + 1} of ${meta.total} is missing, retry the upload`);
          }
          const count = new Transform({ transform(chunk: Buffer, _e, cb) { written += chunk.length; cb(null, chunk); } });
          await pipeline(createReadStream(part), count, out, { end: false });
        }
        await new Promise<void>((resolve, reject) => out.end((e?: Error | null) => (e ? reject(e) : resolve())));
        const onDisk = (await fsp.stat(assembled)).size;
        if (written !== meta.size || onDisk !== meta.size) {
          keep = true;
          return bad(`Upload is incomplete (${onDisk} of ${meta.size} bytes received), retry it`);
        }
        const store = fileStore(g.server);
        const r = await placeUpload(store, g.server, { dir: meta.dir, name: meta.name, rel: meta.rel, extract: meta.extract, source: { file: assembled } });
        await logActivity(id, g.user.id, "file.upload", `${meta.name} → ${meta.dir}${r.overwritten.length ? " (replaced)" : ""}`);
        return NextResponse.json({ ok: true, count: 1, placed: r.placed, overwritten: r.overwritten });
      } finally {
        if (keep) {
          await fsp.rm(path.join(work, "assembled"), { force: true }); // the partial assembly must not linger
          await fsp.rename(work, open).catch(() => undefined);
        }
        else await fsp.rm(work, { recursive: true, force: true });
      }
    }
    return bad("Unknown action");
  } catch (err) {
    if (err instanceof ZipError || err instanceof UploadError) return bad(err.message, err instanceof UploadError ? err.status : 400);
    return errorJson(err);
  }
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(id, "files");
  if ("error" in g) return g.error;
  try {
    const url = new URL(req.url);
    const uploadId = url.searchParams.get("uploadId") ?? "";
    const index = Number(url.searchParams.get("index"));
    const meta = await readMeta(id, uploadId, g.user.id);
    if (!meta) return bad("Upload session not found or expired, start the upload again", 404);
    if (!Number.isInteger(index) || index < 0 || index >= meta.total) return bad("Invalid chunk index");
    const want = expectedPieceBytes(meta, index);
    if (!req.body && want > 0) return bad("Empty chunk");
    await sweepStale(stageRoot(id));
    const now = new Date();
    await fsp.utimes(path.join(stageRoot(id), uploadId), now, now).catch(() => undefined); // activity: keeps a slow upload from looking idle
    const part = path.join(stageRoot(id), uploadId, `part-${index}`);
    const tmp = `${part}.${randomBytes(4).toString("hex")}.tmp`;
    let received = 0;
    // Each piece has one exact size, so the staged total can never exceed the size declared (and checked) at init.
    const cap = new Transform({
      transform(chunk: Buffer, _e, cb) {
        received += chunk.length;
        cb(received > want ? new UploadError(`Chunk ${index + 1} is larger than expected`, 413) : null, chunk);
      },
    });
    try {
      if (req.body) await pipeline(Readable.fromWeb(req.body as never), cap, createWriteStream(tmp));
      else await fsp.writeFile(tmp, "");
      if (received !== want) throw new UploadError(`Chunk ${index + 1} has ${received} bytes, expected ${want}`);
      await fsp.rename(tmp, part); // a retried chunk replaces the earlier attempt atomically
    } catch (err) {
      await fsp.rm(tmp, { force: true });
      throw err;
    }
    return NextResponse.json({ ok: true, received });
  } catch (err) {
    if (err instanceof UploadError) return bad(err.message, err.status);
    return errorJson(err);
  }
}
