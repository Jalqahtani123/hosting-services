import "server-only";
import crypto from "node:crypto";
import path from "node:path";
import type { Server } from "@prisma/client";
import { fileStore } from "./files";
import { addonFolder, loadersFor } from "./modrinth";
import { checkModrinthUpdates, parsePaperJar, type AddonUpdate, type FetchLike } from "./updates-core";
import { createBackup } from "./backups";

const realFetch: FetchLike = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });

export async function checkUpdates(server: Server): Promise<{ addons: AddonUpdate[]; paper: { current: number; latest: number; version: string } | null }> {
  const store = fileStore(server);
  const folder = addonFolder(server.software);
  const entries = (await store.list(folder).catch(() => [])).filter((e) => !e.isDir && e.name.endsWith(".jar"));
  const files = [];
  for (const e of entries) {
    const data = await store.readBinary(e.path);
    files.push({ file: e.path, sha1: crypto.createHash("sha1").update(data).digest("hex") });
  }
  const addons = await checkModrinthUpdates(files, loadersFor(server.software), server.software === "VELOCITY" ? null : server.version, realFetch);

  let paper = null;
  if (server.software === "PAPER") {
    const jar = (await store.list("/").catch(() => [])).map((e) => parsePaperJar(e.name)).find(Boolean);
    if (jar) {
      const res = await fetch(`https://api.papermc.io/v2/projects/paper/versions/${jar.version}/builds`, { signal: AbortSignal.timeout(15_000) });
      if (res.ok) {
        const j = (await res.json()) as { builds: { build: number }[] };
        const latest = Math.max(...j.builds.map((b) => b.build));
        paper = { current: jar.build, latest, version: jar.version };
      }
    }
  }
  return { addons, paper };
}

/** Backs the server up, then swaps one plugin/mod jar for its newest compatible build. */
export async function applyAddonUpdate(server: Server, file: string): Promise<string> {
  const { addons } = await checkUpdates(server);
  const u = addons.find((a) => a.file === file && a.updateAvailable && a.download);
  if (!u || !u.download) throw new Error("No update available for that file");
  if (server.backupSlots > 0) await createBackup(server, `Before updating ${path.posix.basename(file)}`);
  const res = await fetch(u.download.url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const store = fileStore(server);
  await store.upload(addonFolder(server.software), u.download.filename.replace(/[^\w.\- ]/g, "_"), Buffer.from(await res.arrayBuffer()));
  if (path.posix.basename(file) !== u.download.filename) await store.remove([file]);
  return `${path.posix.basename(file)} → ${u.latest}`;
}
