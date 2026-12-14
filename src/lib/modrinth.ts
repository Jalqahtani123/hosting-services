import "server-only";
import type { Server, Software } from "@prisma/client";
import { fileStore } from "./files";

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

export async function resolveModrinth(slug: string, software: Software, mcVersion: string): Promise<{ url: string; filename: string; version: string }> {
  const loaders = loadersFor(software);
  if (!loaders.length) throw new Error("Vanilla and Bedrock servers can't load plugins — switch to Paper, Purpur or Fabric first.");
  const q = (withGame: boolean) =>
    `/project/${encodeURIComponent(slug)}/version?loaders=${encodeURIComponent(JSON.stringify(loaders))}${withGame && software !== "VELOCITY" ? `&game_versions=${encodeURIComponent(JSON.stringify([mcVersion]))}` : ""}`;
  let versions = await api<Version[]>(q(true));
  if (!versions.length) versions = await api<Version[]>(q(false));
  const v = versions[0];
  if (!v) throw new Error(`${slug} has no build for this server type`);
  const file = v.files.find((f) => f.primary) ?? v.files[0];
  return { url: file.url, filename: file.filename, version: v.version_number };
}

export type SearchHit = { slug: string; title: string; description: string; downloads: number; icon: string | null };

export async function searchModrinth(query: string, software: Software, mcVersion: string): Promise<SearchHit[]> {
  const loaders = loadersFor(software);
  if (!loaders.length) return [];
  const facets = [loaders.map((l) => `categories:${l}`), ...(software !== "VELOCITY" ? [[`versions:${mcVersion}`]] : [])];
  const res = await api<{ hits: { slug: string; title: string; description: string; downloads: number; icon_url: string | null }[] }>(
    `/search?limit=12&query=${encodeURIComponent(query)}&facets=${encodeURIComponent(JSON.stringify(facets))}`,
  );
  return res.hits.map((h) => ({ slug: h.slug, title: h.title, description: h.description, downloads: h.downloads, icon: h.icon_url }));
}

/** Downloads the right build into plugins/ or mods/. Mock servers get a clearly-marked placeholder (no download). */
export async function installModrinth(server: Server, slug: string): Promise<string> {
  const store = fileStore(server);
  const folder = addonFolder(server.software);
  if (server.provisioner === "MOCK") {
    const filename = `${slug}.jar`;
    await store.upload(folder, filename, Buffer.from(`Mock provisioner placeholder for Modrinth project "${slug}" — real servers download the actual jar.\n`));
    return filename;
  }
  const { url, filename } = await resolveModrinth(slug, server.software, server.version);
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  await store.upload(folder, filename, Buffer.from(await res.arrayBuffer()));
  return filename;
}
