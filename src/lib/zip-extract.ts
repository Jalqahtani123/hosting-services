import zlib from "node:zlib";
import path from "node:path";
import { ZIP_MAX_ENTRY_BYTES, checkZipEntries, safeRelativePath } from "./dnd-helpers";
import type { FileStore } from "./files";

/**
 * Safe in-process .zip unpacking: paths are validated before anything is written (zip-slip), entry count and sizes
 * are capped, symlinks and encrypted entries are refused. Works against any FileStore, so every backend behaves the same.
 */

export type ZipEntry = { name: string; dir: boolean; size: number; method: number; compSize: number; localOffset: number };

export class ZipError extends Error {}

function readEntries(buf: Buffer): ZipEntry[] {
  const minEocd = 22;
  let eocd = -1;
  for (let i = buf.length - minEocd; i >= Math.max(0, buf.length - minEocd - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError("That file is not a valid .zip");
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new ZipError("Zip64 archives are not supported, re-pack the .zip");
  const entries: ZipEntry[] = [];
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new ZipError("That .zip is corrupted");
    const madeBy = buf.readUInt16LE(p + 4);
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const extAttr = buf.readUInt32LE(p + 38);
    const localOffset = buf.readUInt32LE(p + 42);
    if (p + 46 + nameLen > buf.length) throw new ZipError("That .zip is corrupted");
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    if (flags & 1) throw new ZipError("Password-protected .zip files are not supported");
    if ((madeBy >> 8) === 3 && ((extAttr >>> 16) & 0xf000) === 0xa000) throw new ZipError("That .zip contains a symbolic link and was not extracted");
    entries.push({ name, dir: name.endsWith("/"), size, method, compSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** Parses and validates the archive without writing anything. Throws ZipError on traversal paths or cap violations. */
export function planExtraction(buf: Buffer): ZipEntry[] {
  const entries = readEntries(buf).filter((e) => !e.name.startsWith("__MACOSX/"));
  const problem = checkZipEntries(entries);
  if (problem) throw new ZipError(problem);
  return entries;
}

function entryData(buf: Buffer, e: ZipEntry): Buffer {
  const o = e.localOffset;
  if (o + 30 > buf.length || buf.readUInt32LE(o) !== 0x04034b50) throw new ZipError("That .zip is corrupted");
  const start = o + 30 + buf.readUInt16LE(o + 26) + buf.readUInt16LE(o + 28);
  const raw = buf.subarray(start, start + e.compSize);
  if (e.method === 0) {
    if (e.compSize !== e.size || raw.length !== e.size || e.size > ZIP_MAX_ENTRY_BYTES) throw new ZipError("That .zip is corrupted");
    return raw;
  }
  if (e.method !== 8) throw new ZipError("That .zip uses an unsupported compression method");
  try {
    const out = zlib.inflateRawSync(raw, { maxOutputLength: Math.min(e.size, ZIP_MAX_ENTRY_BYTES) + 1 });
    if (out.length !== e.size) throw new ZipError("That .zip is corrupted");
    return out;
  } catch (err) {
    throw err instanceof ZipError ? err : new ZipError("That .zip could not be read, or an entry is larger than it declares");
  }
}

/** Unpacks into `dir` of the store. `transform` lets the caller guard files (e.g. server.properties) before they are written. */
export async function extractZipToStore(
  store: Pick<FileStore, "upload" | "mkdir">,
  dir: string,
  zip: Buffer,
  transform?: (relPath: string, data: Buffer) => Buffer,
  skip?: (relPath: string, isDir: boolean) => boolean,
): Promise<number> {
  const entries = planExtraction(zip);
  const made = new Set<string>();
  const ensureDir = async (rel: string) => {
    let acc = dir === "/" ? "" : dir;
    for (const seg of rel.split("/")) {
      const parent = acc || "/";
      acc += "/" + seg;
      if (made.has(acc)) continue;
      made.add(acc);
      await store.mkdir(parent, seg).catch(() => undefined); // already exists on some backends
    }
  };
  let files = 0;
  for (const e of entries) {
    const rel = safeRelativePath(e.name)!;
    if (skip?.(e.dir ? `${rel}/` : rel, e.dir)) continue;
    if (e.dir) {
      await ensureDir(rel);
      continue;
    }
    const parent = path.posix.dirname(rel);
    if (parent !== ".") await ensureDir(parent);
    const target = parent === "." ? dir : `${dir === "/" ? "" : dir}/${parent}`;
    let data = entryData(zip, e);
    if (transform) data = transform(rel, data);
    await store.upload(target, path.posix.basename(rel), data, false);
    files++;
  }
  return files;
}
