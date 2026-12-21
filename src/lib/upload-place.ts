import "server-only";
import fs from "node:fs/promises";
import type { FileStore } from "./files";
import { guardServerProperties, isServerPropertiesPath } from "./port-lock";
import { safeRelativePath } from "./dnd-helpers";
import { checkUploadName } from "./upload-rules";
import { extractZipToStore } from "./zip-extract";

export class UploadError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export function maxUploadBytes(): number {
  return Number(process.env.MAX_UPLOAD_MB ?? 512) * 1024 * 1024;
}

export type PlaceResult = { placed: string[]; overwritten: string[] };

/** Splits a folder-drop path ("a/b/c.txt") into folder and name; validates it. A plain name has no folder. */
export function splitTarget(name: string, rel: string | undefined | null): { sub: string; name: string } {
  if (rel) {
    const clean = safeRelativePath(rel);
    if (!clean) throw new UploadError("Invalid file path");
    const slash = clean.lastIndexOf("/");
    const base = clean.slice(slash + 1);
    const bad = checkUploadName(base);
    if (bad) throw new UploadError(bad);
    return { sub: slash >= 0 ? clean.slice(0, slash) : "", name: base };
  }
  const bad = checkUploadName(name);
  if (bad) throw new UploadError(bad);
  return { sub: "", name };
}

/** Folder that holds `dir/sub`, normalised (no trailing slash; "" means root). */
function join(dir: string, sub: string) {
  const base = dir === "/" ? "" : dir.replace(/\/+$/, "");
  return sub ? `${base}/${sub}` : base;
}

async function existing(store: FileStore, dir: string, cache: Map<string, Set<string>>): Promise<Set<string>> {
  const key = dir || "/";
  let set = cache.get(key);
  if (!set) {
    set = new Set((await store.list(key).catch(() => [])).filter((e) => !e.isDir).map((e) => e.name));
    cache.set(key, set);
  }
  return set;
}

/**
 * The single place where an uploaded file lands: the same path validation, server.properties guard, .zip extraction and
 * overwrite reporting for both the one-shot multipart route and the chunked route.
 * `source` is either bytes in memory or a file already on disk (assembled chunks).
 */
export async function placeUpload(
  store: FileStore,
  server: Parameters<typeof guardServerProperties>[1],
  opts: { dir: string; name: string; rel?: string | null; extract: boolean; source: { data: Buffer } | { file: string }; made?: Set<string>; seen?: Map<string, Set<string>> },
): Promise<PlaceResult> {
  const { sub, name } = splitTarget(opts.name, opts.rel);
  const made = opts.made ?? new Set<string>();
  const seen = opts.seen ?? new Map<string, Set<string>>();
  const read = async () => ("data" in opts.source ? opts.source.data : fs.readFile(opts.source.file));
  const guarded = (d: Buffer, at: string) => (isServerPropertiesPath(at) ? Buffer.from(guardServerProperties(d.toString("utf8"), server), "utf8") : d);

  if (opts.extract && name.toLowerCase().endsWith(".zip")) {
    const target = join(opts.dir, sub) || "/";
    const data = await read();
    await extractZipToStore(store, target, data, (r, d) => guarded(d, `${join(opts.dir, sub)}/${r}`));
    return { placed: [`${name} (extracted)`], overwritten: [] };
  }

  let acc = opts.dir === "/" ? "" : opts.dir;
  for (const seg of sub ? sub.split("/") : []) {
    const parent = acc || "/";
    acc += "/" + seg;
    if (!made.has(acc)) {
      made.add(acc);
      await store.mkdir(parent, seg).catch(() => undefined);
    }
  }
  const dest = acc || "/";
  const overwrote = (await existing(store, acc, seen)).has(name);
  const at = `${acc}/${name}`;
  if (isServerPropertiesPath(at)) await store.upload(dest, name, guarded(await read(), at), false);
  else if ("file" in opts.source) await store.uploadFile(dest, name, opts.source.file);
  else await store.upload(dest, name, opts.source.data, false);
  (await existing(store, acc, seen)).add(name);
  return { placed: [at], overwritten: overwrote ? [at] : [] };
}
