import zlib from "node:zlib";
import path from "node:path";
import { ZIP_MAX_ENTRIES, ZIP_MAX_ENTRY_BYTES, ZIP_MAX_TOTAL_BYTES } from "./dnd-helpers";
import { MRPACK_FILE_HOSTS, checkDownloadUrl } from "./addon-sources";
import { isClientOnlyPath, loaderFromCurseManifest, loaderFromDependencies, type PackInfo, type PackLoader } from "./modpack-compat";

/** Minimal in-memory ZIP reader and Modrinth modpack (.mrpack) index parser (pure, unit-tested). */

export type ZipEntry = { name: string; data: () => Buffer };

const MAX_ENTRIES = ZIP_MAX_ENTRIES;
const MAX_ENTRY_BYTES = ZIP_MAX_ENTRY_BYTES;
const BAD_ZIP = "That modpack file is not a valid or readable zip";

/** Reads the central directory of a ZIP held in memory. Only stored and deflated entries are supported. Bounds-checked, with entry-count and size caps. */
export function readZip(buf: Buffer): ZipEntry[] {
  try {
    return parseZip(buf);
  } catch (err) {
    if (err instanceof RangeError) throw new Error(BAD_ZIP);
    throw err;
  }
}

function parseZip(buf: Buffer): ZipEntry[] {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("That file is not a valid zip");
  const count = buf.readUInt16LE(eocd + 10);
  if (count > MAX_ENTRIES) throw new Error("That archive has too many files");
  let p = buf.readUInt32LE(eocd + 16);
  const out: ZipEntry[] = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error("That file is not a valid zip");
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const elen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    if (p + 46 + nlen > buf.length) throw new Error(BAD_ZIP);
    const name = buf.toString("utf8", p + 46, p + 46 + nlen);
    p += 46 + nlen + elen + clen;
    if (name.endsWith("/")) continue;
    if (usize > MAX_ENTRY_BYTES) throw new Error(`${name} is too large`);
    total += usize;
    if (total > ZIP_MAX_TOTAL_BYTES) throw new Error("That modpack would unpack to more than 1 GB");
    out.push({
      name,
      data: () => {
        try {
          if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error(BAD_ZIP);
          const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
          if (start + csize > buf.length) throw new Error(BAD_ZIP);
          const raw = buf.subarray(start, start + csize);
          if (method === 0) {
            if (csize !== usize) throw new Error(BAD_ZIP);
            return Buffer.from(raw);
          }
          if (method !== 8) throw new Error("Unsupported zip compression");
          const outBuf = zlib.inflateRawSync(raw, { maxOutputLength: usize + 1 });
          if (outBuf.length !== usize) throw new Error(BAD_ZIP);
          return outBuf;
        } catch (err) {
          if (err instanceof Error && !(err instanceof RangeError) && !("code" in err)) throw err;
          throw new Error(BAD_ZIP);
        }
      },
    });
  }
  return out;
}

export type MrpackFile = { path: string; url: string; size: number; sha1: string | null };
export type MrpackPlan = { name: string; mcVersion: string | null; loader: PackLoader | null; loaderVersion: string | null; files: MrpackFile[]; skipped: number; overrides: { path: string; entry: ZipEntry }[] };

/** A relative path that stays inside the server folder, or null. */
export function safeRelPath(p: string): string | null {
  const clean = path.posix.normalize(p.replace(/\\/g, "/"));
  if (!clean || clean.startsWith("/") || clean.startsWith("..") || clean.includes("/../") || /^[A-Za-z]:/.test(clean)) return null;
  return clean;
}

/** Turns a .mrpack into what has to be downloaded and which bundled override files to copy. Client-only files are skipped. */
export function planMrpack(buf: Buffer): MrpackPlan {
  const entries = readZip(buf);
  const index = entries.find((e) => e.name === "modrinth.index.json");
  if (!index) throw new Error("That modpack file has no modrinth.index.json");
  const j = JSON.parse(index.data().toString("utf8")) as {
    name?: string;
    dependencies?: Record<string, string>;
    files?: { path: string; hashes?: { sha1?: string }; downloads?: string[]; fileSize?: number; env?: { server?: string } }[];
  };
  const files: MrpackFile[] = [];
  let skipped = 0;
  for (const f of j.files ?? []) {
    const rel = safeRelPath(f.path ?? "");
    if (!rel) throw new Error("The modpack contains an unsafe file path");
    if (f.env?.server === "unsupported") {
      skipped++;
      continue;
    }
    const url = (f.downloads ?? []).find((d) => checkDownloadUrl(d, [""], MRPACK_FILE_HOSTS).ok);
    if (!url) throw new Error(`${rel} has no download from an allowed host`);
    files.push({ path: rel, url, size: Number(f.fileSize) || 0, sha1: f.hashes?.sha1 ?? null });
  }
  const overrides: MrpackPlan["overrides"] = [];
  for (const e of entries) {
    const m = /^(?:overrides|server-overrides)\/(.+)$/.exec(e.name);
    if (!m) continue;
    const rel = safeRelPath(m[1]);
    if (!rel) throw new Error("The modpack contains an unsafe file path");
    if (isClientOnlyPath(rel)) {
      skipped++;
      continue;
    }
    overrides.push({ path: rel, entry: e });
  }
  return { name: j.name ?? "modpack", mcVersion: j.dependencies?.minecraft ?? null, ...loaderFromDependencies(j.dependencies), files, skipped, overrides };
}

/** The loader and Minecraft version of a CurseForge pack zip from its manifest.json; empty when it has none or it is unreadable. */
export function curseZipInfo(buf: Buffer): PackInfo {
  try {
    const m = readZip(buf).find((e) => e.name === "manifest.json");
    if (m) return loaderFromCurseManifest(JSON.parse(m.data().toString("utf8")));
  } catch {
    /* extraction reports a broken zip with a clearer message */
  }
  return { loader: null, loaderVersion: null, mcVersion: null };
}
