import "server-only";
import { UA } from "./addon-download";
import { CF_CLASS, CF_GAME_ID, CF_LOADER, curatedFor, type AddonCategory, type ProjectType, type SourceProject } from "./addon-sources";

/** CurseForge (https://docs.curseforge.com): live API when CURSEFORGE_API_KEY is set, the built-in catalog otherwise. The key never leaves the server. */

const API = "https://api.curseforge.com/v1";

export const hasCurseForgeKey = (): boolean => !!process.env.CURSEFORGE_API_KEY?.trim();

async function cf<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { "User-Agent": UA, Accept: "application/json", "x-api-key": process.env.CURSEFORGE_API_KEY!.trim() }, signal: AbortSignal.timeout(15_000) });
  if (res.status === 404) throw new Error("Not found on CurseForge");
  if (!res.ok) throw new Error(`CurseForge ${res.status}`);
  return (await res.json()) as T;
}

type CfMod = {
  id: number;
  name: string;
  slug: string;
  summary: string;
  downloadCount: number;
  logo?: { thumbnailUrl?: string; url?: string } | null;
  dateModified?: string;
  authors?: { name: string }[];
  categories?: { name: string }[];
  classId?: number;
  links?: { websiteUrl?: string };
};

export type CfFile = {
  id: number;
  displayName: string;
  fileName: string;
  downloadUrl: string | null;
  gameVersions: string[];
  hashes?: { value: string; algo: number }[];
  serverPackFileId?: number | null;
  releaseType?: number;
};

/** A CurseForge project as a card. Mods and packs are treated as running on both sides; plugins and server packs only on the server. */
export function mapCfMod(m: CfMod, projectType: ProjectType): SourceProject {
  return {
    slug: m.slug,
    title: m.name,
    description: m.summary ?? "",
    downloads: Math.floor(Number(m.downloadCount) || 0),
    icon: m.logo?.thumbnailUrl ?? m.logo?.url ?? null,
    author: m.authors?.[0]?.name ?? null,
    updated: m.dateModified ?? null,
    categories: (m.categories ?? []).map((c) => c.name),
    clientSide: projectType === "plugin" ? "unsupported" : "required",
    serverSide: "required",
    source: "curseforge",
    projectType,
    ref: String(m.id),
    url: m.links?.websiteUrl ?? `https://www.curseforge.com/minecraft/${projectType}/${m.slug}`,
  };
}

const CF_CATEGORY_SEARCH: Partial<Record<AddonCategory, string>> = { performance: "performance", admin: "admin", world: "world" };

export type CfBrowse = { projectType: ProjectType; category: AddonCategory; query: string; software: string; mcVersion: string };

/** Live CurseForge search sorted by downloads; the built-in catalog without a key. */
export async function browseCurseForge(f: CfBrowse): Promise<SourceProject[]> {
  if (!hasCurseForgeKey()) return curatedFor(f);
  const p = new URLSearchParams({ gameId: String(CF_GAME_ID), classId: String(CF_CLASS[f.projectType]), sortField: "6", sortOrder: "desc", pageSize: "24", gameVersion: f.mcVersion });
  const loader = CF_LOADER[f.software];
  if (loader && f.projectType !== "resourcepack") p.set("modLoaderType", String(loader));
  const text = [f.query.trim(), f.projectType === "modpack" ? "" : CF_CATEGORY_SEARCH[f.category] ?? ""].filter(Boolean).join(" ");
  if (text) p.set("searchFilter", text);
  const res = await cf<{ data: CfMod[] }>(`/mods/search?${p}`);
  return res.data.filter((m) => m.summary?.trim() && m.downloadCount >= 50).map((m) => mapCfMod(m, f.projectType));
}

export async function cfProjectBySlug(slug: string, projectType: ProjectType | null): Promise<SourceProject | null> {
  if (!hasCurseForgeKey()) return null;
  const p = new URLSearchParams({ gameId: String(CF_GAME_ID), slug });
  if (projectType) p.set("classId", String(CF_CLASS[projectType]));
  const res = await cf<{ data: CfMod[] }>(`/mods/search?${p}`);
  const m = res.data[0];
  if (!m) return null;
  const type = projectType ?? (Object.entries(CF_CLASS).find(([, id]) => id === m.classId)?.[0] as ProjectType | undefined) ?? "mod";
  return mapCfMod(m, type);
}

const CDN = (id: number, name: string) => `https://edge.forgecdn.net/files/${Math.floor(id / 1000)}/${id % 1000}/${encodeURIComponent(name)}`;

export type CfResolved = { url: string; filename: string; sha1: string | null; version: string; exact: boolean };

/** Newest file for the server's Minecraft version and loader. `serverPack` swaps a modpack's file for its dedicated server pack. */
export async function resolveCurseForgeFile(modId: number, projectType: ProjectType, software: string, mcVersion: string, serverPack = false): Promise<CfResolved> {
  const base = new URLSearchParams({ pageSize: "30" });
  const loader = CF_LOADER[software];
  if (loader && projectType !== "resourcepack" && projectType !== "modpack") base.set("modLoaderType", String(loader));
  const load = async (withGame: boolean) => {
    const q = new URLSearchParams(base);
    if (withGame) q.set("gameVersion", mcVersion);
    return (await cf<{ data: CfFile[] }>(`/mods/${modId}/files?${q}`)).data;
  };
  let files = await load(true);
  let exact = files.length > 0;
  if (!files.length) files = await load(false);
  files.sort((a, b) => (a.releaseType ?? 1) - (b.releaseType ?? 1) || b.id - a.id);
  let file = files[0];
  if (!file) throw new Error("This project has no build for this server");
  if (serverPack && file.serverPackFileId) file = (await cf<{ data: CfFile }>(`/mods/${modId}/files/${file.serverPackFileId}`)).data;
  exact = exact && file.gameVersions.includes(mcVersion);
  const sha1 = file.hashes?.find((h) => h.algo === 1)?.value ?? null;
  return { url: file.downloadUrl ?? CDN(file.id, file.fileName), filename: file.fileName, sha1, version: file.displayName, exact };
}
