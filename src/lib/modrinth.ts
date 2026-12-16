import "server-only";
import type { Server, Software } from "@prisma/client";
import { fileStore } from "./files";
import { cleanHits, mapProject, type AddonProject } from "./addon-catalog";

/** Installs plugins/mods straight from Modrinth (https://docs.modrinth.com/api/). */

const API = "https://api.modrinth.com/v2";
const UA = "mc-hosting-panel/1.0 (self-hosted Minecraft panel)";

export function loadersFor(software: Software): string[] {
  switch (software) {
    case "PAPER":
      return ["paper", "spigot", "bukkit"];
    case "PURPUR":
      return ["purpur", "paper", "spigot", "bukkit"];
    case "FABRIC":
      return ["fabric"];
    case "FORGE":
      return ["forge"];
    case "NEOFORGE":
      return ["neoforge"];
    case "VELOCITY":
      return ["velocity"];
    default:
      return [];
  }
}

export function addonFolder(software: Software): "/plugins" | "/mods" {
  return software === "FABRIC" || software === "FORGE" || software === "NEOFORGE" ? "/mods" : "/plugins";
}

type Version = { id: string; version_number: string; files: { url: string; filename: string; primary: boolean }[] };

async function api<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15_000) });
  if (res.status === 404) throw new Error("Not found on Modrinth");
  if (!res.ok) throw new Error(`Modrinth ${res.status}`);
  return (await res.json()) as T;
}

async function resolveModrinth(slug: string, software: Software, mcVersion: string, versionId?: string): Promise<{ url: string; filename: string; version: string }> {
  const loaders = loadersFor(software);
  if (!loaders.length) throw new Error("Vanilla and Bedrock servers can't load plugins, switch to Paper, Purpur or Fabric first.");
  const q = (withGame: boolean) =>
    `/project/${encodeURIComponent(slug)}/version?loaders=${encodeURIComponent(JSON.stringify(loaders))}${withGame && software !== "VELOCITY" ? `&game_versions=${encodeURIComponent(JSON.stringify([mcVersion]))}` : ""}`;
  let versions = await api<Version[]>(q(true));
  if (!versions.length) versions = await api<Version[]>(q(false));
  const v = versionId ? versions.find((x) => x.id === versionId) : versions[0];
  if (versionId && !v) throw new Error("That version is not available for this server");
  if (!v) throw new Error(`${slug} has no build for this server type`);
  const file = v.files.find((f) => f.primary) ?? v.files[0];
  return { url: file.url, filename: file.filename, version: v.version_number };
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
    ...(software !== "VELOCITY" ? [[`versions:${mcVersion}`]] : []),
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
    `/project/${encodeURIComponent(slug)}/version?loaders=${encodeURIComponent(JSON.stringify(loaders))}${withGame && software !== "VELOCITY" ? `&game_versions=${encodeURIComponent(JSON.stringify([mcVersion]))}` : ""}`;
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
  const { url, filename } = await resolveModrinth(slug, server.software, server.version, versionId);
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  await store.upload(folder, filename, Buffer.from(await res.arrayBuffer()));
  return filename;
}
