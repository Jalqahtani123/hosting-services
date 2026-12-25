import "server-only";
import path from "node:path";
import { createHash } from "node:crypto";
import type { Server } from "@prisma/client";
import { fileStore } from "./files";
import { createBackup } from "./backups";
import { DOWNLOAD_LIMITS, CURATED_CURSEFORGE, curatedFor, looksLikeLink, parseProjectUrl, safeFileName, type AddonCategory, type ProjectType, type SourceFilter, type SourceProject, type AddonSource } from "./addon-sources";
import { addonFolder, browseModrinth, modrinthProject, resolveModrinthFile } from "./modrinth";
import { browseCurseForge, cfProjectBySlug, hasCurseForgeKey, resolveCurseForgeFile } from "./curseforge";
import { guardedDownload } from "./addon-download";
import { curseZipInfo, planMrpack } from "./mrpack";
import { assertPackCompatible, isClientOnlyPath, InstallError, type CompatResult } from "./modpack-compat";
import { guardServerProperties, isServerPropertiesPath } from "./port-lock";
import { ZipError, extractZipToStore } from "./zip-extract";

/** Unified search and 1-click install across Modrinth and CurseForge. */

export type BrowseInput = { projectType: ProjectType; category: AddonCategory; source: SourceFilter; query: string; software: Server["software"]; mcVersion: string };
export type BrowseResult = { projects: SourceProject[]; notes: string[]; curseforgeLive: boolean };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Paste a Modrinth or CurseForge project link and get that one project back. */
async function projectFromLink(q: string, input: BrowseInput): Promise<SourceProject[]> {
  const link = parseProjectUrl(q);
  if (!link) throw new Error("Paste a project link from modrinth.com or curseforge.com");
  const type = link.projectType ?? input.projectType;
  if (link.source === "modrinth") {
    const p = await modrinthProject(link.slug);
    if (!p) throw new Error("That project was not found on Modrinth");
    return [p];
  }
  const live = await cfProjectBySlug(link.slug, type).catch(() => null);
  if (live) return [live];
  const curated = CURATED_CURSEFORGE.find((c) => c.slug === link.slug);
  if (curated) return [curated];
  // No key and not in the built-in catalog: the same slug usually exists on Modrinth.
  const mirror = await modrinthProject(link.slug).catch(() => null);
  if (mirror) return [mirror];
  throw new Error("That CurseForge project isn't available for 1-click install here. Try the Modrinth version of it.");
}

/** Plugins/mods/modpacks/resource packs for this server, popular first. A failing source degrades to the built-in catalog instead of an error. */
export async function browseAddons(input: BrowseInput): Promise<BrowseResult> {
  const q = input.query.trim().slice(0, 200);
  if (looksLikeLink(q)) return { projects: await projectFromLink(q, input), notes: [], curseforgeLive: hasCurseForgeKey() };
  const f = { ...input, query: q };
  const notes: string[] = [];
  const want = (s: AddonSource) => input.source === "all" || input.source === s;
  const [mr, cf] = await Promise.allSettled([
    want("modrinth") ? browseModrinth(f) : Promise.resolve([]),
    want("curseforge") ? browseCurseForge(f) : Promise.resolve([]),
  ]);
  let list: SourceProject[] = [];
  if (mr.status === "fulfilled") list.push(...mr.value);
  else notes.push("Modrinth is not reachable right now, showing the built-in catalog.");
  if (cf.status === "fulfilled") list.push(...cf.value);
  else notes.push("CurseForge is not reachable right now, showing the built-in catalog.");
  if (mr.status === "rejected" && cf.status === "fulfilled" && !cf.value.length && want("curseforge")) list.push(...curatedFor(f));
  if (mr.status === "rejected" && cf.status === "rejected") list = curatedFor(f);
  const seen = new Set<string>();
  const projects = list
    // Modrinth first (live icons and full metadata), then CurseForge; most-downloaded first inside each source.
    .sort((a, b) => Number(b.source === "modrinth") - Number(a.source === "modrinth") || b.downloads - a.downloads)
    // One card per project: the same title on both sources keeps the Modrinth entry.
    // Titles with no ASCII letters or digits (Arabic, CJK, emoji) normalise to "": key those by source and ref so they never hide each other.
    .filter((p) => {
      const key = norm(p.title) || `${p.source}:${p.ref}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return { projects, notes, curseforgeLive: hasCurseForgeKey() };
}

export type InstallRequest = { source: AddonSource; projectType: ProjectType; ref: string; versionId?: string };
export type Resolved = { url: string; filename: string; sha1: string | null; version: string; exact: boolean };

/** Where the file comes from: CurseForge's API with a key, otherwise the curated entry's Modrinth listing. */
export async function resolveRequest(server: Pick<Server, "software" | "version">, req: InstallRequest, serverPack = false): Promise<Resolved> {
  if (req.source === "modrinth") return resolveModrinthFile(req.ref, server.software, server.version, req.versionId, req.projectType);
  if (hasCurseForgeKey()) {
    let id = Number(req.ref);
    if (!Number.isInteger(id)) {
      const p = await cfProjectBySlug(req.ref, req.projectType);
      id = Number(p?.ref);
    }
    if (!Number.isInteger(id)) throw new Error("That CurseForge project was not found");
    return resolveCurseForgeFile(id, req.projectType, server.software, server.version, serverPack);
  }
  const curated = CURATED_CURSEFORGE.find((c) => c.slug === req.ref && c.projectType === req.projectType);
  if (!curated?.mirror) throw new Error("That CurseForge project needs the CurseForge connection, which isn't set up. Use the Modrinth version.");
  return resolveModrinthFile(curated.mirror, server.software, server.version, req.versionId, req.projectType);
}

export type InstallOutcome = { file: string; exact: boolean; version: string; /** Modpack installs: files written, client-only files left out, and a note when only the Minecraft patch differs. */ installed?: number; skipped?: number; warning?: CompatResult["warning"] };

async function mapLimit<T>(items: T[], n: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

/** Installs a plugin or mod jar into plugins/ or mods/. */
async function installJar(server: Server, req: InstallRequest): Promise<InstallOutcome> {
  const store = fileStore(server);
  const folder = addonFolder(server.software);
  if (server.provisioner === "MOCK") {
    const file = `${req.ref}.jar`;
    await store.upload(folder, file, Buffer.from(`Mock provisioner placeholder for "${req.ref}" from ${req.source}, real servers download the actual jar.\n`));
    return { file, exact: true, version: "mock" };
  }
  const r = await resolveRequest(server, req);
  const name = safeFileName(r.filename, [".jar"]);
  if (!name) throw new Error("The download is not a plain .jar file");
  const { data, sha1 } = await guardedDownload(r.url, { exts: [".jar"], maxBytes: DOWNLOAD_LIMITS.addon });
  if (r.sha1 && r.sha1.toLowerCase() !== sha1) throw new Error("The download failed its integrity check, try again");
  await store.upload(folder, name, data!);
  return { file: name, exact: r.exact, version: r.version };
}

/** Pack content must never be able to change the ports or player cap the panel owns. */
function guardPackFile(server: Server, rel: string, data: Buffer): Buffer {
  return isServerPropertiesPath(`/${rel}`) ? Buffer.from(guardServerProperties(data.toString("utf8"), server), "utf8") : data;
}

/** Installs a modpack into the server: a .mrpack (index files + overrides) or a CurseForge server pack zip. A backup is taken first. */
async function installModpack(server: Server, req: InstallRequest): Promise<InstallOutcome> {
  if (!["FABRIC", "FORGE", "NEOFORGE"].includes(server.software) && server.provisioner !== "MOCK") throw new InstallError("modpack.err.needsModded", { loader: "Fabric, Forge or NeoForge", mc: "" });
  const store = fileStore(server);
  if (server.provisioner === "MOCK") {
    await store.upload("/modpacks", `${req.ref}.txt`, Buffer.from(`Mock provisioner placeholder for modpack "${req.ref}".\n`));
    return { file: `${req.ref}.txt`, exact: true, version: "mock" };
  }
  const r = await resolveRequest(server, req, true);
  const isMr = /\.mrpack$/i.test(r.filename);
  const exts = isMr ? [".mrpack"] : [".zip"];
  const { data, sha1 } = await guardedDownload(r.url, { exts, maxBytes: DOWNLOAD_LIMITS.modpack });
  if (r.sha1 && r.sha1.toLowerCase() !== sha1) throw new Error("The modpack download failed its integrity check, try again");
  if (!isMr) {
    const name = safeFileName(r.filename, [".zip"]);
    if (!name) throw new Error("The download is not a plain .zip file");
    const { warning } = assertPackCompatible(curseZipInfo(data!), server);
    if (server.backupSlots > 0) await createBackup(server, `Before installing ${r.filename}`);
    let skipped = 0;
    try {
      const installed = await extractZipToStore(store, "/", data!, (rel, d) => guardPackFile(server, rel, d), (rel, isDir) => (isClientOnlyPath(rel) ? (isDir || skipped++, true) : false));
      return { file: name, exact: r.exact, version: r.version, installed, skipped, warning };
    } catch (err) {
      if (err instanceof ZipError) throw new Error(err.message);
      throw err;
    }
  }
  const plan = planMrpack(data!);
  const { warning } = assertPackCompatible(plan, server);
  if (server.backupSlots > 0) await createBackup(server, `Before installing ${r.filename}`);
  for (const o of plan.overrides) {
    await store.upload(path.posix.dirname(`/${o.path}`), path.posix.basename(o.path), guardPackFile(server, o.path, o.entry.data()));
  }
  await mapLimit(plan.files, 6, async (f) => {
    const dl = await guardedDownload(f.url, { exts: [""], maxBytes: DOWNLOAD_LIMITS.addon, hosts: new Set(["cdn.modrinth.com"]) });
    if (f.sha1 && createHash("sha1").update(dl.data!).digest("hex") !== f.sha1.toLowerCase()) throw new Error(`${path.posix.basename(f.path)} failed its integrity check`);
    await store.upload(path.posix.dirname(`/${f.path}`), path.posix.basename(f.path), guardPackFile(server, f.path, dl.data!));
  });
  return { file: r.filename, exact: r.exact, version: r.version, installed: plan.files.length + plan.overrides.length, skipped: plan.skipped, warning };
}

export async function installProject(server: Server, req: InstallRequest): Promise<InstallOutcome> {
  if (req.projectType === "resourcepack") throw new Error("Resource packs are applied from the Resource Pack tab");
  return req.projectType === "modpack" ? installModpack(server, req) : installJar(server, req);
}

/** The pack zip to hand to players: its download link and SHA-1 (from the API, verified by hashing the file). */
export async function resolveResourcePack(server: Pick<Server, "software" | "version">, req: InstallRequest): Promise<{ url: string; sha1: string; exact: boolean; filename: string }> {
  const r = await resolveRequest(server, { ...req, projectType: "resourcepack" });
  const dl = await guardedDownload(r.url, { exts: [".zip"], maxBytes: DOWNLOAD_LIMITS.pack, keep: false });
  if (r.sha1 && r.sha1.toLowerCase() !== dl.sha1) throw new Error("The resource pack failed its integrity check, try again");
  return { url: r.url, sha1: dl.sha1, exact: r.exact, filename: r.filename };
}
