import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Server } from "@prisma/client";
import { serverDir } from "./paths";
import { parseProperties, updateProperties, DEFAULT_PROPERTIES } from "./properties";
import { folderSizeMb } from "./disk";
import { usesLocalFiles } from "./provisioner";

const run = promisify(execFile);

export function assertLocal(server: Server) {
  if (!usesLocalFiles(server.provisioner)) throw new Error("World tools work on servers hosted on this machine. For remote servers use the Files tab.");
}

export async function levelName(server: Server): Promise<string> {
  const text = await fs.readFile(path.join(serverDir(server.id), "server.properties"), "utf8").catch(() => DEFAULT_PROPERTIES);
  const name = parseProperties(text)["level-name"] || "world";
  return name.replace(/[^\w.\- ]/g, "") || "world";
}

/** The overworld plus Paper/Spigot-style split dimension folders. */
export async function worldFolders(server: Server): Promise<string[]> {
  const name = await levelName(server);
  const dir = serverDir(server.id);
  const candidates = [name, `${name}_nether`, `${name}_the_end`];
  const out: string[] = [];
  for (const c of candidates) if (await fs.stat(path.join(dir, c)).then((s) => s.isDirectory()).catch(() => false)) out.push(c);
  return out;
}

export async function worldInfo(server: Server) {
  assertLocal(server);
  const dir = serverDir(server.id);
  const name = await levelName(server);
  const folders = await worldFolders(server);
  const dims = [];
  for (const f of folders) {
    const st = await fs.stat(path.join(dir, f));
    dims.push({ name: f, sizeMb: (await folderSizeMb(path.join(dir, f), 10_000)) ?? 0, modifiedAt: st.mtime.toISOString() });
  }
  const props = parseProperties(await fs.readFile(path.join(dir, "server.properties"), "utf8").catch(() => DEFAULT_PROPERTIES));
  return { levelName: name, seed: props["level-seed"] ?? "", dims, totalMb: dims.reduce((a, d) => a + d.sizeMb, 0) };
}

/** Streams-friendly: builds a zip of the world folders in a temp file and returns its path. */
export async function zipWorld(server: Server): Promise<{ file: string; name: string }> {
  assertLocal(server);
  const folders = await worldFolders(server);
  if (!folders.length) throw new Error("This server has no world yet — start it once to generate one.");
  const tmp = await fs.mkdtemp(path.join(serverDir(server.id), "..", `.zip-${server.id}-`));
  const file = path.join(tmp, "world.zip");
  await run("zip", ["-r", "-q", file, ...folders], { cwd: serverDir(server.id), timeout: 30 * 60_000, maxBuffer: 1024 * 1024 });
  return { file, name: `${server.name.replace(/[^\w.-]+/g, "_")}-world.zip` };
}

/** Finds the folder that contains level.dat inside an extracted upload (max 3 levels deep). */
async function findLevelDir(root: string, depth = 0): Promise<string | null> {
  if (await fs.stat(path.join(root, "level.dat")).then(() => true).catch(() => false)) return root;
  if (depth >= 3) return null;
  for (const e of await fs.readdir(root, { withFileTypes: true })) {
    if (e.isDirectory() && !e.name.startsWith("__MACOSX")) {
      const hit = await findLevelDir(path.join(root, e.name), depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

/** Replaces the current world with an uploaded .zip (server must be stopped). */
export async function replaceWorldFromZip(server: Server, zip: Buffer) {
  assertLocal(server);
  const dir = serverDir(server.id);
  const tmp = await fs.mkdtemp(path.join(dir, "..", `.upload-${server.id}-`));
  try {
    await fs.writeFile(path.join(tmp, "upload.zip"), zip);
    await run("unzip", ["-o", "-q", path.join(tmp, "upload.zip"), "-d", path.join(tmp, "x")], { timeout: 10 * 60_000 });
    const level = await findLevelDir(path.join(tmp, "x"));
    if (!level) throw new Error("That .zip doesn't contain a Minecraft world (no level.dat found).");
    const name = await levelName(server);
    for (const f of await worldFolders(server)) await fs.rm(path.join(dir, f), { recursive: true, force: true });
    await fs.rename(level, path.join(dir, name));
    // single-player style worlds keep nether/end inside DIM-1 / DIM1 — that works as-is on Paper too
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

/** Deletes the world folders (a fresh world generates on next start), optionally with a new seed. */
export async function resetWorld(server: Server, seed?: string) {
  assertLocal(server);
  const dir = serverDir(server.id);
  for (const f of await worldFolders(server)) await fs.rm(path.join(dir, f), { recursive: true, force: true });
  if (seed !== undefined) {
    const propsPath = path.join(dir, "server.properties");
    const text = await fs.readFile(propsPath, "utf8").catch(() => DEFAULT_PROPERTIES);
    await fs.writeFile(propsPath, updateProperties(text, { "level-seed": seed.replace(/[\r\n]/g, "").slice(0, 64) }));
  }
}
