import { MONTHS_AR } from "./utils";
/**
 * Plugin / mod catalog rules (pure, client-safe): what counts as server-compatible, how search hits are cleaned and
 * de-duplicated, and the curated Essentials list.
 */
export type CatalogHit = { slug: string; title: string; description: string; downloads: number; icon: string | null };

/** Client-side only projects that must never be offered for a server (they crash or do nothing on a dedicated server). */
export const CLIENT_ONLY_SLUGS: ReadonlySet<string> = new Set([
  "sodium", "iris", "optifine", "mouse-tweaks", "mousetweaks", "indium", "sodium-extra", "reeses-sodium-options", "embeddium", "rubidium",
  "oculus", "entity-culling", "ferritecore-client", "modmenu", "mod-menu", "xaeros-minimap", "xaeros-world-map", "journeymap", "jei-client",
  "inventory-profiles-next", "appleskin", "sound-physics-remastered", "continuity", "lambdynamiclights", "dynamic-fps", "replaymod",
  "zoomify", "ok-zoomer", "betterf3", "shulkerboxtooltip", "freecam", "litematica", "minihud", "tweakeroo", "malilib", "worldedit-cui",
  "fabric-language-kotlin-client", "controlling", "searchables", "jade-client", "iris-shaders", "bobby", "no-chat-reports-client",
]);

const CLIENT_ONLY_TITLES = /\b(sodium|iris shaders?|optifine|mouse tweaks|minimap|shaders?|resource ?pack|texture ?pack|hud|zoom|fps)\b/i;

export function isClientOnly(hit: Pick<CatalogHit, "slug" | "title">, serverSide?: string | null): boolean {
  if (serverSide === "unsupported") return true;
  if (CLIENT_ONLY_SLUGS.has(hit.slug.toLowerCase())) return true;
  return serverSide === undefined || serverSide === null ? CLIENT_ONLY_TITLES.test(hit.title) : false;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Drops empty / broken entries, client-only projects and duplicates (same slug, or same title): the most downloaded copy wins. */
export function cleanHits<T extends CatalogHit>(hits: T[], serverSideOf: (h: T) => string | null | undefined = () => undefined): T[] {
  const best = new Map<string, T>();
  for (const h of hits) {
    if (!h.slug || !h.title?.trim() || !h.description?.trim() || h.description.trim().length < 8) continue;
    if (h.downloads < 50) continue; // empty / abandoned / spam
    if (isClientOnly(h, serverSideOf(h))) continue;
    const key = norm(h.title) || h.slug;
    const cur = best.get(key);
    if (!cur || h.downloads > cur.downloads) best.set(key, h);
  }
  return [...best.values()].sort((a, b) => b.downloads - a.downloads);
}

export type EssentialAddon = { slug: string; name: string; description: string; kind: "PLUGIN" | "MOD" };

/** Curated "Popular / Essentials" plugins, in the order shown. */
export const ESSENTIAL_PLUGINS: readonly EssentialAddon[] = [
  { slug: "luckperms", name: "LuckPerms", description: "Ranks and permissions", kind: "PLUGIN" },
  { slug: "essentialsx", name: "EssentialsX", description: "Core commands, homes and kits", kind: "PLUGIN" },
  { slug: "viaversion", name: "ViaVersion", description: "Let newer clients join", kind: "PLUGIN" },
  { slug: "geyser", name: "GeyserMC", description: "Bedrock players on Java servers", kind: "PLUGIN" },
  { slug: "bluemap", name: "BlueMap", description: "3D web map of your world", kind: "PLUGIN" },
  { slug: "spark", name: "Spark", description: "Performance profiler", kind: "PLUGIN" },
  { slug: "chunky", name: "Chunky", description: "Pre-generate your world", kind: "PLUGIN" },
];

/** Server-side essentials for Fabric / Forge / NeoForge servers. */
export const ESSENTIAL_MODS: readonly EssentialAddon[] = [
  { slug: "fabric-api", name: "Fabric API", description: "Required by most Fabric mods", kind: "MOD" },
  { slug: "lithium", name: "Lithium", description: "Server performance", kind: "MOD" },
  { slug: "ferrite-core", name: "FerriteCore", description: "Lower memory use", kind: "MOD" },
  { slug: "spark", name: "Spark", description: "Performance profiler", kind: "MOD" },
  { slug: "chunky", name: "Chunky", description: "Pre-generate your world", kind: "MOD" },
  { slug: "luckperms", name: "LuckPerms", description: "Ranks and permissions", kind: "MOD" },
];

export function essentialsFor(modded: boolean, software?: string): EssentialAddon[] {
  if (!modded) return [...ESSENTIAL_PLUGINS];
  // Fabric API only exists for Fabric; Forge / NeoForge servers skip it and the Fabric-only tweaks.
  return ESSENTIAL_MODS.filter((m) => software === "FABRIC" || !["fabric-api", "lithium", "ferrite-core"].includes(m.slug));
}

/* ───────────── Rich project cards ───────────── */

/** A Modrinth project as shown on a card. */
export type AddonProject = CatalogHit & {
  author: string | null;
  updated: string | null;
  categories: string[];
  /** Modrinth's client_side / server_side: required, optional, unsupported or unknown (missing when the API did not say). */
  clientSide?: string | null;
  serverSide?: string | null;
};

type RawProject = {
  slug: string;
  title?: string;
  description?: string;
  downloads?: number;
  icon_url?: string | null;
  author?: string | null;
  date_modified?: string | null;
  updated?: string | null;
  categories?: string[];
  client_side?: string | null;
  server_side?: string | null;
};

/** Maps a Modrinth search hit / project object to a card (pure, unit-tested). */
export function mapProject(r: RawProject): AddonProject {
  return {
    slug: r.slug,
    title: r.title ?? r.slug,
    description: r.description ?? "",
    downloads: Number(r.downloads) || 0,
    icon: r.icon_url ?? null,
    author: r.author ?? null,
    updated: r.date_modified ?? r.updated ?? null,
    categories: r.categories ?? [],
    // left out (undefined) when Modrinth did not send them, so projects without the fields look exactly as before
    clientSide: r.client_side ?? undefined,
    serverSide: r.server_side ?? undefined,
  };
}

export type EnvBadge = { label: "Server-only" | "Client & server"; hint: string; tone: "server" | "both" };

const USED = new Set(["required", "optional"]);

/**
 * The environment pill on a card, from Modrinth's client_side / server_side.
 * Works on the server and nobody needs it on their own game -> "Server-only"; works on both sides -> "Client & server".
 * Anything unknown, or a project the server can't run, shows no pill.
 */
export function envBadge(clientSide: string | null | undefined, serverSide: string | null | undefined): EnvBadge | null {
  const server = (serverSide ?? "").toLowerCase();
  const client = (clientSide ?? "").toLowerCase();
  if (!USED.has(server)) return null;
  if (client === "unsupported") return { label: "Server-only", hint: "Install it on the server only, players don't need anything.", tone: "server" };
  if (!USED.has(client)) return null;
  return {
    label: "Client & server",
    hint: client === "required" ? "Players must install it on their own game too." : "Works on the server, players can optionally add it to their game too.",
    tone: "both",
  };
}

/** 950 → "950", 185_100 → "185.1K", 12_400_000 → "12.4M". */
export function formatDownloads(n: number): string {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  const fmt = (x: number, unit: string) => `${(Math.floor(x * 10) / 10).toFixed(1).replace(/\.0$/, "")}${unit}`;
  if (v >= 1_000_000_000) return fmt(v / 1_000_000_000, "B");
  if (v >= 1_000_000) return fmt(v / 1_000_000, "M");
  if (v >= 1_000) return fmt(v / 1_000, "K");
  return String(v);
}

/** ISO date → "Mar 25, 2026" (UTC, so server and browser agree). Unparseable input → "". */
export function formatUpdated(iso: string | null | undefined, lang: "en" | "ar" = "en"): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (lang === "ar") return `${d.getUTCDate()} ${MONTHS_AR[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** The installed jar (if any) that belongs to a project: its file name contains the project's slug or title. */
export function findInstalledFile<F extends { name: string }>(project: Pick<CatalogHit, "slug" | "title">, files: F[]): F | undefined {
  const keys = [squash(project.slug), squash(project.title)].filter((k) => k.length >= 3);
  return files.find((f) => {
    const n = squash(f.name.replace(/\.disabled$/i, ""));
    return keys.some((k) => n.includes(k));
  });
}

/** Loader label for the compatibility pill. */
export function loaderLabel(software: string): string {
  const map: Record<string, string> = { PAPER: "Paper", PURPUR: "Purpur", FABRIC: "Fabric", FORGE: "Forge", NEOFORGE: "NeoForge", VELOCITY: "Velocity", BUNGEECORD: "BungeeCord" };
  return map[software] ?? software;
}

/* ───────────── One-click packs ───────────── */

export type AddonPack = { id: string; name: string; description: string; slugs: string[]; software: readonly string[] };

const PLUGIN_SERVERS = ["PAPER", "PURPUR"] as const;

export const ADDON_PACKS: readonly AddonPack[] = [
  { id: "essentials", name: "Server Essentials Pack", description: "Ranks, core commands, version support and a profiler.", slugs: ["luckperms", "essentialsx", "viaversion", "spark"], software: PLUGIN_SERVERS },
  { id: "bedrock", name: "Bedrock Crossplay Pack", description: "Let phone and console players join your Java server.", slugs: ["geyser", "floodgate"], software: [...PLUGIN_SERVERS, "FABRIC", "VELOCITY"] },
  { id: "world", name: "World & Live Map Pack", description: "A 3D web map and world pre-generation.", slugs: ["bluemap", "chunky"], software: [...PLUGIN_SERVERS, "FABRIC"] },
  { id: "fabric-performance", name: "Server Performance Pack", description: "Faster ticks, lower memory use and a profiler.", slugs: ["fabric-api", "lithium", "ferrite-core", "spark"], software: ["FABRIC"] },
  { id: "fabric-utility", name: "Voice & Utility Pack", description: "Proximity voice chat, permissions and pre-generation.", slugs: ["simple-voice-chat", "luckperms", "chunky"], software: ["FABRIC"] },
  { id: "forge-utility", name: "Performance & Voice Pack", description: "Profiler, lower memory use and proximity voice chat.", slugs: ["spark", "ferrite-core", "simple-voice-chat"], software: ["FORGE", "NEOFORGE"] },
];

export function packsFor(software: string): AddonPack[] {
  return ADDON_PACKS.filter((p) => p.software.includes(software));
}
