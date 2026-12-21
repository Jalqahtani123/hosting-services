import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Server } from "@prisma/client";
import { craftyLocalDir } from "./paths";
import { serverDataDir } from "./server-paths";
import { craftyDeleteFiles, craftyListFiles, craftyMkdir, craftyReadFile, craftyRenameFile, craftyUploadFile, craftyWriteFile } from "./crafty";
import { guardPath } from "./crafty-payload";
import { usesLocalFiles } from "./provisioner";
import { ptero } from "./provisioner/pterodactyl";

const run = promisify(execFile);

export type FileEntry = { name: string; path: string; isDir: boolean; size: number; modifiedAt: string };

export interface FileStore {
  list(dir: string): Promise<FileEntry[]>;
  read(file: string): Promise<string>;
  readBinary(file: string): Promise<Buffer>;
  write(file: string, content: string): Promise<void>;
  upload(dir: string, name: string, data: Buffer, extract?: boolean): Promise<void>;
  /** Moves a file already on this machine's disk into place without loading it into memory (local stores), or reads it for API stores. */
  uploadFile(dir: string, name: string, srcPath: string): Promise<void>;
  mkdir(dir: string, name: string): Promise<void>;
  remove(paths: string[]): Promise<void>;
  rename(from: string, to: string): Promise<void>;
}

export const MAX_EDIT_BYTES = 2 * 1024 * 1024;
export const EDITABLE_EXT = [".yml", ".yaml", ".json", ".properties", ".txt", ".toml", ".cfg", ".conf", ".log", ".sk", ".ini", ".mcmeta"];

export function normalizeRel(p: string): string {
  const clean = path.posix.normalize("/" + (p || "").replace(/\\/g, "/"));
  return clean === "/" ? "/" : clean.replace(/\/$/, "");
}

function safeName(name: string): string {
  const n = path.posix.basename(name.replace(/\\/g, "/"));
  if (!n || n === "." || n === "..") throw new Error("Invalid file name");
  return n;
}

class LocalFileStore implements FileStore {
  private realRootCache: string | null = null;
  constructor(private root: string) {}

  private abs(rel: string): string {
    const full = path.resolve(this.root, "." + normalizeRel(rel));
    if (full !== this.root && !full.startsWith(this.root + path.sep)) throw new Error("Path escapes server directory");
    return full;
  }

  private async realRoot(): Promise<string> {
    if (!this.realRootCache) {
      await fs.mkdir(this.root, { recursive: true });
      this.realRootCache = await fs.realpath(this.root);
    }
    return this.realRootCache;
  }

  private inside(root: string, p: string) {
    return p === root || p.startsWith(root + path.sep);
  }

  /**
   * Lexical check plus symlink check: the nearest existing ancestor (or the target itself) must resolve inside the
   * real server root, and the target itself must not be a link leading elsewhere. `follow=false` (remove, rename source)
   * only checks the parent, because deleting or moving a link never touches what it points to.
   */
  private async safe(rel: string, follow = true): Promise<string> {
    const abs = this.abs(rel);
    const root = await this.realRoot();
    if (abs === this.root) return abs;
    let probe = follow ? abs : path.dirname(abs);
    for (;;) {
      try {
        const real = await fs.realpath(probe);
        if (!this.inside(root, real)) throw new Error("Path escapes server directory");
        break;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
        // A dangling link also reports ENOENT: refuse it, it could be created later to point anywhere.
        if (await fs.lstat(probe).then((s) => s.isSymbolicLink(), () => false)) throw new Error("Path escapes server directory");
        if (probe === this.root) break;
        probe = path.dirname(probe);
      }
    }
    return abs;
  }

  /** Owner of the server folder: files we create get the same owner so the container user (UID 1000) can use them. */
  private async ownerOf(): Promise<{ uid: number; gid: number } | null> {
    const st = await fs.stat(this.root).catch(() => null);
    return st ? { uid: st.uid, gid: st.gid } : null;
  }

  private async adopt(target: string, isDir: boolean) {
    const owner = await this.ownerOf();
    if (!owner) return;
    await fs.chown(target, owner.uid, owner.gid).catch(() => undefined);
    await fs.chmod(target, isDir ? 0o775 : 0o664).catch(() => undefined);
  }

  /** mkdir -p that gives every folder it creates the server folder's owner. */
  private async mkdirOwned(dir: string) {
    const missing: string[] = [];
    for (let p = dir; p !== this.root && !(await fs.stat(p).then(() => true, () => false)); p = path.dirname(p)) missing.push(p);
    await fs.mkdir(dir, { recursive: true });
    for (const p of missing.reverse()) await this.adopt(p, true);
  }

  async list(dir: string) {
    const root = await this.realRoot();
    const abs = await this.safe(dir);
    const entries = await fs.readdir(abs, { withFileTypes: true });
    const out: FileEntry[] = [];
    for (const e of entries) {
      const full = path.join(abs, e.name);
      if (e.isSymbolicLink()) {
        const real = await fs.realpath(full).catch(() => null);
        if (!real || !this.inside(root, real)) continue; // never reveal what an outside link points at
      }
      const st = await fs.stat(full).catch(() => null);
      if (!st) continue;
      out.push({
        name: e.name,
        path: path.posix.join(normalizeRel(dir), e.name),
        isDir: st.isDirectory(),
        size: st.isDirectory() ? 0 : st.size,
        modifiedAt: st.mtime.toISOString(),
      });
    }
    return out.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
  }

  async read(file: string) {
    const abs = await this.safe(file);
    const st = await fs.stat(abs);
    if (st.size > MAX_EDIT_BYTES) throw new Error("File is too large to edit in the browser (max 2 MB)");
    return fs.readFile(abs, "utf8");
  }

  async readBinary(file: string) {
    return fs.readFile(await this.safe(file));
  }

  async write(file: string, content: string) {
    const abs = await this.safe(file);
    await this.mkdirOwned(path.dirname(abs));
    await fs.writeFile(abs, content, "utf8");
    await this.adopt(abs, false);
  }

  /** Writes next to the target and renames, so a reader never sees a half-written file. */
  private async place(target: string, fill: (tmp: string) => Promise<void>) {
    const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.${Date.now().toString(36)}.part`);
    try {
      await fill(tmp);
      await this.adopt(tmp, false);
      await fs.rename(tmp, target);
    } catch (err) {
      await fs.rm(tmp, { force: true });
      throw err;
    }
  }

  private async unzip(target: string, targetDir: string) {
    await run("unzip", ["-o", "-q", target, "-d", targetDir], { timeout: 120_000 });
    await fs.rm(target, { force: true });
  }

  async upload(dir: string, name: string, data: Buffer, extract = false) {
    const targetDir = await this.safe(dir);
    await this.mkdirOwned(targetDir);
    const target = await this.safe(path.posix.join(normalizeRel(dir), safeName(name)));
    await this.place(target, (tmp) => fs.writeFile(tmp, data));
    if (extract && target.toLowerCase().endsWith(".zip")) await this.unzip(target, targetDir);
  }

  async uploadFile(dir: string, name: string, srcPath: string) {
    const targetDir = await this.safe(dir);
    await this.mkdirOwned(targetDir);
    const target = await this.safe(path.posix.join(normalizeRel(dir), safeName(name)));
    await this.place(target, (tmp) => fs.copyFile(srcPath, tmp));
  }

  async mkdir(dir: string, name: string) {
    const abs = await this.safe(path.posix.join(normalizeRel(dir), safeName(name)));
    await this.mkdirOwned(abs);
  }

  async remove(paths: string[]) {
    for (const p of paths) {
      const abs = await this.safe(p, false);
      if (abs === this.root) throw new Error("Refusing to delete the server root");
      await fs.rm(abs, { recursive: true, force: true });
    }
  }

  async rename(from: string, to: string) {
    const src = await this.safe(from, false);
    const dest = await this.safe(to, false);
    await this.mkdirOwned(path.dirname(dest));
    await fs.rename(src, dest);
  }
}

class PterodactylFileStore implements FileStore {
  constructor(private ident: string) {}
  private u(p: string) {
    return `/servers/${this.ident}/files${p}`;
  }

  async list(dir: string) {
    type L = { data: { attributes: { name: string; size: number; is_file: boolean; modified_at: string } }[] };
    const res = await ptero<L>("client", this.u(`/list?directory=${encodeURIComponent(normalizeRel(dir))}`));
    return res.data
      .map(({ attributes: a }) => ({
        name: a.name,
        path: path.posix.join(normalizeRel(dir), a.name),
        isDir: !a.is_file,
        size: a.size,
        modifiedAt: a.modified_at,
      }))
      .sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
  }
  async read(file: string) {
    return ptero<string>("client", this.u(`/contents?file=${encodeURIComponent(normalizeRel(file))}`));
  }
  async readBinary(file: string) {
    const { attributes } = await ptero<{ attributes: { url: string } }>("client", this.u(`/download?file=${encodeURIComponent(normalizeRel(file))}`));
    const res = await fetch(attributes.url);
    return Buffer.from(await res.arrayBuffer());
  }
  async write(file: string, content: string) {
    await ptero("client", this.u(`/write?file=${encodeURIComponent(normalizeRel(file))}`), {
      method: "POST",
      body: content,
      headers: { "Content-Type": "text/plain" },
    });
  }
  async upload(dir: string, name: string, data: Buffer, extract = false) {
    const { attributes } = await ptero<{ attributes: { url: string } }>("client", this.u("/upload"));
    const form = new FormData();
    form.append("files", new Blob([new Uint8Array(data)]), safeName(name));
    const res = await fetch(`${attributes.url}&directory=${encodeURIComponent(normalizeRel(dir))}`, { method: "POST", body: form });
    if (!res.ok) throw new Error(`Upload failed (${res.status})`);
    if (extract && name.toLowerCase().endsWith(".zip")) {
      await ptero("client", this.u("/decompress"), { method: "POST", body: JSON.stringify({ root: normalizeRel(dir), file: safeName(name) }) });
      await this.remove([path.posix.join(normalizeRel(dir), safeName(name))]);
    }
  }
  async uploadFile(dir: string, name: string, srcPath: string) {
    await this.upload(dir, name, await fs.readFile(srcPath));
  }
  async mkdir(dir: string, name: string) {
    await ptero("client", this.u("/create-folder"), { method: "POST", body: JSON.stringify({ root: normalizeRel(dir), name: safeName(name) }) });
  }
  async remove(paths: string[]) {
    const groups = new Map<string, string[]>();
    for (const p of paths) {
      const n = normalizeRel(p);
      const d = path.posix.dirname(n);
      groups.set(d, [...(groups.get(d) ?? []), path.posix.basename(n)]);
    }
    for (const [root, files] of groups) await ptero("client", this.u("/delete"), { method: "POST", body: JSON.stringify({ root, files }) });
  }
  async rename(from: string, to: string) {
    await ptero("client", this.u("/rename"), {
      method: "PUT",
      body: JSON.stringify({ root: "/", files: [{ from: normalizeRel(from).slice(1), to: normalizeRel(to).slice(1) }] }),
    });
  }
}

/** Files of a Crafty server that is NOT mounted into this container: everything goes through the Crafty API. */
class CraftyApiFileStore implements FileStore {
  constructor(private craftyId: string) {}

  list(dir: string) {
    return craftyListFiles(this.craftyId, dir);
  }
  async read(file: string) {
    const text = await craftyReadFile(this.craftyId, file);
    if (Buffer.byteLength(text) > MAX_EDIT_BYTES) throw new Error("File is too large to edit in the browser (max 2 MB)");
    return text;
  }
  async readBinary(file: string): Promise<Buffer> {
    guardPath(file);
    throw new Error("Binary file access needs CRAFTY_SERVERS_DIR (mount Crafty's servers folder into this container)");
  }
  write(file: string, content: string) {
    return craftyWriteFile(this.craftyId, file, content);
  }
  async upload(dir: string, name: string, data: Buffer, extract = false) {
    await craftyUploadFile(this.craftyId, dir, safeName(name), data);
    if (extract && name.toLowerCase().endsWith(".zip")) throw new Error("Extracting archives needs CRAFTY_SERVERS_DIR, the zip was uploaded but not unpacked");
  }
  async uploadFile(dir: string, name: string, srcPath: string) {
    await this.upload(dir, name, await fs.readFile(srcPath));
  }
  mkdir(dir: string, name: string) {
    return craftyMkdir(this.craftyId, dir, safeName(name));
  }
  remove(paths: string[]) {
    return craftyDeleteFiles(this.craftyId, paths.map((p) => guardPath(p)));
  }
  rename(from: string, to: string) {
    return craftyRenameFile(this.craftyId, from, to);
  }
}

export function fileStore(server: Pick<Server, "id" | "slug" | "provisioner" | "pterodactylUuid"> & { craftyId?: string | null }): FileStore {
  if (usesLocalFiles(server.provisioner)) return new LocalFileStore(serverDataDir(server));
  if (server.provisioner === "PTERODACTYL" && server.pterodactylUuid) return new PterodactylFileStore(server.pterodactylUuid);
  if (server.provisioner === "CRAFTY") {
    if (!server.craftyId) throw new Error("This server is not linked to a game host yet");
    const local = craftyLocalDir(server.craftyId);
    return local ? new LocalFileStore(local) : new CraftyApiFileStore(server.craftyId);
  }
  throw new Error("Files are not available for externally managed servers");
}
