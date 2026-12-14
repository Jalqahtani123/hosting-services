import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Server } from "@prisma/client";
import { serverDir } from "./paths";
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
  constructor(private root: string) {}

  private abs(rel: string): string {
    const full = path.resolve(this.root, "." + normalizeRel(rel));
    if (full !== this.root && !full.startsWith(this.root + path.sep)) throw new Error("Path escapes server directory");
    return full;
  }

  async list(dir: string) {
    await fs.mkdir(this.root, { recursive: true });
    const abs = this.abs(dir);
    const entries = await fs.readdir(abs, { withFileTypes: true });
    const out: FileEntry[] = [];
    for (const e of entries) {
      const st = await fs.stat(path.join(abs, e.name)).catch(() => null);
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
    const abs = this.abs(file);
    const st = await fs.stat(abs);
    if (st.size > MAX_EDIT_BYTES) throw new Error("File is too large to edit in the browser (max 2 MB)");
    return fs.readFile(abs, "utf8");
  }

  async readBinary(file: string) {
    return fs.readFile(this.abs(file));
  }

  async write(file: string, content: string) {
    const abs = this.abs(file);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, content, "utf8");
  }

  async upload(dir: string, name: string, data: Buffer, extract = false) {
    const targetDir = this.abs(dir);
    await fs.mkdir(targetDir, { recursive: true });
    const target = path.join(targetDir, safeName(name));
    await fs.writeFile(target, data);
    if (extract && target.toLowerCase().endsWith(".zip")) {
      await run("unzip", ["-o", "-q", target, "-d", targetDir], { timeout: 120_000 });
      await fs.rm(target, { force: true });
    }
  }

  async mkdir(dir: string, name: string) {
    await fs.mkdir(path.join(this.abs(dir), safeName(name)), { recursive: true });
  }

  async remove(paths: string[]) {
    for (const p of paths) {
      const abs = this.abs(p);
      if (abs === this.root) throw new Error("Refusing to delete the server root");
      await fs.rm(abs, { recursive: true, force: true });
    }
  }

  async rename(from: string, to: string) {
    const dest = this.abs(to);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.rename(this.abs(from), dest);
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

export function fileStore(server: Pick<Server, "id" | "provisioner" | "pterodactylUuid">): FileStore {
  if (usesLocalFiles(server.provisioner)) return new LocalFileStore(serverDir(server.id));
  if (server.provisioner === "PTERODACTYL" && server.pterodactylUuid) return new PterodactylFileStore(server.pterodactylUuid);
  if (server.provisioner === "CRAFTY") throw new Error("Files for Crafty-linked servers are managed in Crafty Controller until the server is migrated to this panel.");
  throw new Error("Files are not available for externally managed servers");
}
