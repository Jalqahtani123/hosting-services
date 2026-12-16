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
