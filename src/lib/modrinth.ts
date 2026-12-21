import "server-only";
import type { Server, Software } from "@prisma/client";
import { fileStore } from "./files";
import { cleanHits, mapProject, type AddonProject } from "./addon-catalog";
import { DOWNLOAD_LIMITS, MODRINTH_CATEGORY_FACETS, modrinthLoaders, type AddonCategory, type ProjectType, type SourceProject } from "./addon-sources";
import { guardedDownload, UA } from "./addon-download";
import { isProxy } from "./minecraft";

/** Installs plugins/mods straight from Modrinth (https://docs.modrinth.com/api/). */

const API = "https://api.modrinth.com/v2";

export function loadersFor(software: Software): string[] {
  return modrinthLoaders(software);
}

export function addonFolder(software: Software): "/plugins" | "/mods" {
  return software === "FABRIC" || software === "FORGE" || software === "NEOFORGE" ? "/mods" : "/plugins";
}

type Version = { id: string; version_number: string; game_versions?: string[]; files: { url: string; filename: string; primary: boolean; hashes?: { sha1?: string } }[] };

async function api<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15_000) });
  if (res.status === 404) throw new Error("Not found on Modrinth");
  if (!res.ok) throw new Error(`Modrinth ${res.status}`);
  return (await res.json()) as T;
}

export type ResolvedFile = { url: string; filename: string; version: string; sha1: string | null; /** false when no build matched the server's Minecraft version and the newest one was used. */ exact: boolean };

/** Finds the file to install: right loader for plugins, mods and modpacks; any loader for resource packs. */
export async function resolveModrinthFile(slug: string, software: Software, mcVersion: string, versionId?: string, projectType: ProjectType = "plugin"): Promise<ResolvedFile> {
  const loaders = projectType === "resourcepack" ? [] : modrinthLoaders(software);
  if (projectType !== "resourcepack" && !loaders.length) throw new Error("Vanilla and Bedrock servers can't load plugins, switch to Paper, Purpur or Fabric first.");
  const q = (withGame: boolean) => {
    const parts: string[] = [];
    if (loaders.length) parts.push(`loaders=${encodeURIComponent(JSON.stringify(loaders))}`);
    if (withGame && !isProxy(software)) parts.push(`game_versions=${encodeURIComponent(JSON.stringify([mcVersion]))}`);
    return `/project/${encodeURIComponent(slug)}/version${parts.length ? `?${parts.join("&")}` : ""}`;
  };
  let versions = await api<Version[]>(q(true));
  let exact = versions.length > 0;
  if (!versions.length) versions = await api<Version[]>(q(false));
  const v = versionId ? versions.find((x) => x.id === versionId) : versions[0];
  if (versionId && !v) throw new Error("That version is not available for this server");
  if (!v) throw new Error(`${slug} has no build for this server type`);
  if (versionId) exact = !!v.game_versions?.includes(mcVersion);
  const file = v.files.find((f) => f.primary) ?? v.files[0];
  if (!file) throw new Error(`${slug} has no downloadable file`);
  return { url: file.url, filename: file.filename, version: v.version_number, sha1: file.hashes?.sha1 ?? null, exact };
}

export type SearchHit = AddonProject;

type RawHit = { slug: string; title: string; description: string; downloads: number; icon_url: string | null; client_side?: string; server_side?: string; author?: string; date_modified?: string; categories?: string[] };

export async function searchModrinth(query: string, software: Software, mcVersion: string): Promise<SearchHit[]> {
  const loaders = loadersFor(software);
  if (!loaders.length) return [];
  // server_side required|optional keeps server plugins / mods and drops client-only projects (Sodium, Iris, Mouse Tweaks, ...).
  const facets = [
    loaders.map((l) => `categories:${l}`),
    ["server_side:required", "server_side:optional"],
    ...(!isProxy(software) ? [[`versions:${mcVersion}`]] : []),
  ];
  const res = await api<{ hits: RawHit[] }>(`/search?limit=30&query=${encodeURIComponent(query)}&facets=${encodeURIComponent(JSON.stringify(facets))}`);
  const raw = new Map(res.hits.map((h) => [h.slug, h]));
  return cleanHits(res.hits.map(mapProject), (h) => raw.get(h.slug)?.server_side).slice(0, 12);
}

/** Cards for a fixed list of project slugs (Popular tab and packs); unknown slugs are skipped. */
export async function projectsBySlug(slugs: string[]): Promise<SearchHit[]> {
  if (!slugs.length) return [];
  const list = await api<(RawHit & { updated?: string })[]>(`/projects?ids=${encodeURIComponent(JSON.stringify(slugs))}`);
  const bySlug = new Map(list.map((p) => [p.slug, mapProject(p)]));
  return slugs.map((s) => bySlug.get(s)).filter((p): p is SearchHit => !!p);
}

export type AddonVersion = { id: string; label: string; published: string; gameVersions: string[] };

/** Versions of one project that fit this server, newest first (falls back to any game version when none match). */
export async function listAddonVersions(slug: string, software: Software, mcVersion: string): Promise<AddonVersion[]> {
  const loaders = loadersFor(software);
  if (!loaders.length) return [];
  type V = { id: string; version_number: string; name?: string; date_published: string; game_versions: string[] };
  const q = (withGame: boolean) =>
    `/project/${encodeURIComponent(slug)}/version?loaders=${encodeURIComponent(JSON.stringify(loaders))}${withGame && !isProxy(software) ? `&game_versions=${encodeURIComponent(JSON.stringify([mcVersion]))}` : ""}`;
  let versions = await api<V[]>(q(true));
  if (!versions.length) versions = await api<V[]>(q(false));
  return versions.slice(0, 15).map((v) => ({ id: v.id, label: v.version_number, published: v.date_published, gameVersions: v.game_versions }));
}

/** Downloads the right build into plugins/ or mods/. Mock servers get a clearly-marked placeholder (no download). */
export async function installModrinth(server: Server, slug: string, versionId?: string): Promise<string> {
  const store = fileStore(server);
  const folder = addonFolder(server.software);
  if (server.provisioner === "MOCK") {
    const filename = `${slug}.jar`;
    await store.upload(folder, filename, Buffer.from(`Mock provisioner placeholder for Modrinth project "${slug}", real servers download the actual jar.\n`));
    return filename;
  }
  const { url, filename } = await resolveModrinthFile(slug, server.software, server.version, versionId);
  const { data } = await guardedDownload(url, { exts: [".jar"], maxBytes: DOWNLOAD_LIMITS.addon });
  await store.upload(folder, filename, data!);
  return filename;
}

/* ───────────── Unified browse (plugins, mods, modpacks, resource packs) ───────────── */

type BrowseHit = RawHit & { project_type?: string; project_id?: string };

export type ModrinthBrowse = { projectType: ProjectType; category: AddonCategory; query: string; software: Software; mcVersion: string };

/** Live Modrinth search sorted by downloads. Plugins and mods keep only server-capable projects; packs and modpacks are not side-filtered. */
export async function browseModrinth(f: ModrinthBrowse): Promise<SourceProject[]> {
  const loaders = f.projectType === "resourcepack" ? [] : modrinthLoaders(f.software);
  if (f.projectType !== "resourcepack" && !loaders.length) return [];
  const facets: string[][] = [];
  if (f.projectType === "modpack" || f.projectType === "resourcepack") facets.push([`project_type:${f.projectType}`]);
  if (loaders.length) facets.push(loaders.map((l) => `categories:${l}`));
  if (f.projectType === "plugin" || f.projectType === "mod") facets.push(["server_side:required", "server_side:optional"]);
  if (!isProxy(f.software)) facets.push([`versions:${f.mcVersion}`]);
  const cats = f.projectType === "modpack" ? [] : MODRINTH_CATEGORY_FACETS[f.category];
  if (cats.length) facets.push(cats.map((c) => `categories:${c}`));
  const res = await api<{ hits: BrowseHit[] }>(`/search?limit=30&index=downloads&query=${encodeURIComponent(f.query)}&facets=${encodeURIComponent(JSON.stringify(facets))}`);
  const raw = new Map(res.hits.map((h) => [h.slug, h]));
  const mapped = res.hits.map(mapProject);
  const cleaned = f.projectType === "plugin" || f.projectType === "mod"
    ? cleanHits(mapped, (h) => raw.get(h.slug)?.server_side)
    : mapped.filter((h) => h.downloads >= 50 && h.description.trim().length >= 8).sort((a, b) => b.downloads - a.downloads);
  return cleaned.slice(0, 24).map((h) => ({ ...h, source: "modrinth" as const, projectType: f.projectType, ref: h.slug, url: `https://modrinth.com/${f.projectType}/${h.slug}` }));
}

/** One project by slug (pasted link), as a card. */
export async function modrinthProject(slug: string): Promise<SourceProject | null> {
  const list = await projectsBySlug([slug]);
  const raw = await api<{ project_type: string }>(`/project/${encodeURIComponent(slug)}`).catch(() => null);
  if (!list[0]) return null;
  const type = (raw?.project_type === "resourcepack" || raw?.project_type === "modpack" ? raw.project_type : "mod") as ProjectType;
  return { ...list[0], source: "modrinth", projectType: type, ref: slug, url: `https://modrinth.com/${type}/${slug}` };
}
