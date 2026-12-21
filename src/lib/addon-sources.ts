/**
 * Unified add-on sources (pure, client-safe): project types, what a server runs, pasted-link parsing, the download host
 * allow-list and the built-in curated CurseForge catalog used when no CurseForge API key is configured.
 */
import type { AddonProject } from "./addon-catalog";

export type ProjectType = "plugin" | "mod" | "modpack" | "resourcepack";
export type AddonSource = "modrinth" | "curseforge";
export type SourceFilter = "all" | AddonSource;
export type AddonCategory = "popular" | "performance" | "admin" | "world" | "modpacks";

export const CATEGORIES: readonly { id: AddonCategory; label: string }[] = [
  { id: "popular", label: "Popular" },
  { id: "performance", label: "Performance" },
  { id: "admin", label: "Admin & Protection" },
  { id: "world", label: "World & Gameplay" },
  { id: "modpacks", label: "Modpacks" },
];

/** A card in the unified grid: a Modrinth or CurseForge project. `ref` is what the installer needs (Modrinth slug, CurseForge slug or id). */
export type SourceProject = AddonProject & {
  source: AddonSource;
  projectType: ProjectType;
  ref: string;
  /** Project page, for "view on" links. */
  url: string;
  /** Curated entries without an API key: the same project's slug on Modrinth, used to fetch the file. */
  mirror?: string;
};

const MODDED = new Set(["FABRIC", "FORGE", "NEOFORGE"]);

export const isModded = (software: string): boolean => MODDED.has(software);

/** Tab label: "Plugins" (Paper/Purpur/Spigot), "Mods & Modpacks" (Fabric/Forge/NeoForge), "Plugins & Mods" for hybrid/proxy/vanilla. */
export function addonTabLabel(software: string): string {
  if (software === "PAPER" || software === "PURPUR" || software === "SPIGOT" || software === "VELOCITY" || software === "BUNGEECORD") return "Plugins";
  if (MODDED.has(software)) return "Mods & Modpacks";
  return "Plugins & Mods";
}

/** Project types a server of this software can install from the add-on grid. */
export function projectTypesFor(software: string): ProjectType[] {
  if (MODDED.has(software)) return ["mod", "modpack"];
  if (software === "PAPER" || software === "PURPUR" || software === "SPIGOT" || software === "VELOCITY" || software === "BUNGEECORD") return ["plugin"];
  return [];
}

export function modrinthLoaders(software: string): string[] {
  switch (software) {
    case "PAPER": return ["paper", "spigot", "bukkit"];
    case "PURPUR": return ["purpur", "paper", "spigot", "bukkit"];
    case "SPIGOT": return ["spigot", "bukkit"];
    case "FABRIC": return ["fabric"];
    case "FORGE": return ["forge"];
    case "NEOFORGE": return ["neoforge"];
    case "VELOCITY": return ["velocity"];
    case "BUNGEECORD": return ["bungeecord"];
    default: return [];
  }
}

/** CurseForge mod-loader ids (Forge 1, Fabric 4, NeoForge 6); plugins and resource packs have none. */
export const CF_LOADER: Readonly<Record<string, number>> = { FORGE: 1, FABRIC: 4, NEOFORGE: 6 };
/** CurseForge class ids: Bukkit plugins, mods, modpacks, resource packs. */
export const CF_CLASS: Readonly<Record<ProjectType, number>> = { plugin: 5, mod: 6, modpack: 4471, resourcepack: 12 };
export const CF_GAME_ID = 432;

/** Modrinth category facets for each pill (Popular and Modpacks add none). */
export const MODRINTH_CATEGORY_FACETS: Readonly<Record<AddonCategory, string[]>> = {
  popular: [],
  modpacks: [],
  performance: ["optimization"],
  admin: ["management", "utility"],
  world: ["worldgen", "adventure", "game-mechanics", "mobs"],
};

/* ───────────── Download safety (SSRF) ───────────── */

export const ALLOWED_DOWNLOAD_HOSTS: ReadonlySet<string> = new Set([
  "cdn.modrinth.com", "edge.forgecdn.net", "mediafilez.forgecdn.net", "api.modrinth.com", "api.curseforge.com",
]);

/** Hosts a .mrpack index may pull its files from: Modrinth's CDN only (files hosted elsewhere are refused). */
export const MRPACK_FILE_HOSTS: ReadonlySet<string> = new Set(["cdn.modrinth.com"]);

export const DOWNLOAD_LIMITS = { addon: 256 * 1024 * 1024, pack: 250 * 1024 * 1024, modpack: 512 * 1024 * 1024 } as const;

export type UrlVerdict = { ok: true; url: URL } | { ok: false; reason: string };

/** https only, no credentials, host on the allow-list and an expected file extension. */
export function checkDownloadUrl(input: string, exts: readonly string[], hosts: ReadonlySet<string> = ALLOWED_DOWNLOAD_HOSTS): UrlVerdict {
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    return { ok: false, reason: "That download link is not valid" };
  }
  if (u.protocol !== "https:") return { ok: false, reason: "Only https downloads are allowed" };
  if (u.username || u.password) return { ok: false, reason: "Links with passwords aren't allowed" };
  if (u.port && u.port !== "443") return { ok: false, reason: "That download host is not allowed" };
  if (!hosts.has(u.hostname.toLowerCase())) return { ok: false, reason: "That download host is not allowed" };
  let file: string;
  try {
    file = decodeURIComponent(u.pathname.split("/").pop() ?? "").toLowerCase();
  } catch {
    return { ok: false, reason: "That download link is not valid" };
  }
  if (!exts.some((e) => file.endsWith(e))) return { ok: false, reason: `Unexpected file type, expected ${exts.join(" or ")}` };
  return { ok: true, url: u };
}

/** Only a plain file name may be written into the server: no folders, no dots-only, no odd characters. */
export function safeFileName(name: string, exts: readonly string[]): string | null {
  const n = name.trim();
  if (!n || n.length > 120 || !/^[A-Za-z0-9][A-Za-z0-9 _.()+,'\-[\]]*$/.test(n) || n.includes("..")) return null;
  return exts.some((e) => n.toLowerCase().endsWith(e)) ? n : null;
}

/* ───────────── Pasted links ───────────── */

export type ParsedLink = { source: AddonSource; slug: string; projectType: ProjectType | null };

const MR_TYPES: Record<string, ProjectType> = { plugin: "plugin", mod: "mod", modpack: "modpack", resourcepack: "resourcepack", datapack: "mod" };
const CF_TYPES: Record<string, ProjectType> = { "bukkit-plugins": "plugin", "mc-mods": "mod", modpacks: "modpack", "texture-packs": "resourcepack" };
const SLUG = /^[a-z0-9][a-z0-9_.-]{0,63}$/i;

/** Understands modrinth.com/<type>/<slug> and curseforge.com/minecraft/<section>/<slug> project links. Anything else is null. */
export function parseProjectUrl(input: string): ParsedLink | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const parts = u.pathname.split("/").filter(Boolean);
  if (host === "modrinth.com" && parts.length >= 2 && parts[0] in MR_TYPES && SLUG.test(parts[1])) {
    return { source: "modrinth", slug: parts[1], projectType: MR_TYPES[parts[0]] };
  }
  if (host === "curseforge.com" && parts[0] === "minecraft" && parts.length >= 3 && parts[1] in CF_TYPES && SLUG.test(parts[2])) {
    return { source: "curseforge", slug: parts[2], projectType: CF_TYPES[parts[1]] };
  }
  return null;
}

export function looksLikeLink(q: string): boolean {
  return /^https?:\/\//i.test(q.trim());
}

/* ───────────── Built-in curated CurseForge catalog ───────────── */

type Seed = { slug: string; title: string; description: string; downloads: number; author: string; updated: string; type: ProjectType; cats: AddonCategory[]; server: "server" | "both"; mirror: string; loaders?: string[] };

const SEEDS: readonly Seed[] = [
  // Plugins (Bukkit)
  { slug: "luckperms", title: "LuckPerms", description: "A permissions plugin for Minecraft servers with groups, tracks, a web editor and multi-server sync.", downloads: 6_800_000, author: "Luck", updated: "2026-10-02", type: "plugin", cats: ["popular", "admin"], server: "server", mirror: "luckperms" },
  { slug: "essentialsx", title: "EssentialsX", description: "The essential toolkit: homes, warps, kits, economy, chat formatting and over 100 commands.", downloads: 41_000_000, author: "EssentialsX Team", updated: "2026-09-18", type: "plugin", cats: ["popular", "admin"], server: "server", mirror: "essentialsx" },
  { slug: "worldedit", title: "WorldEdit", description: "In-game map editor with selections, copy and paste, brushes and thousands of fast block operations.", downloads: 78_000_000, author: "sk89q", updated: "2026-08-21", type: "plugin", cats: ["popular", "world"], server: "server", mirror: "worldedit" },
  { slug: "worldguard", title: "WorldGuard", description: "Protect regions of your world from griefing, restrict PvP, mobs and more with flags.", downloads: 61_000_000, author: "sk89q", updated: "2026-08-21", type: "plugin", cats: ["popular", "admin"], server: "server", mirror: "worldguard" },
  { slug: "coreprotect", title: "CoreProtect", description: "Fast, efficient block logging and rollback to undo griefing and inspect who changed what.", downloads: 9_400_000, author: "Intelli", updated: "2026-07-30", type: "plugin", cats: ["popular", "admin"], server: "server", mirror: "coreprotect" },
  { slug: "vault", title: "Vault", description: "Economy, permissions and chat API that most plugins use to talk to each other.", downloads: 52_000_000, author: "Sleaker", updated: "2026-05-11", type: "plugin", cats: ["popular", "admin"], server: "server", mirror: "vault" },
  { slug: "placeholderapi", title: "PlaceholderAPI", description: "Show live data in chat, scoreboards, holograms and menus with one shared placeholder system.", downloads: 38_000_000, author: "extended_clip", updated: "2026-09-04", type: "plugin", cats: ["popular"], server: "server", mirror: "placeholderapi" },
  { slug: "viaversion", title: "ViaVersion", description: "Let players on newer Minecraft versions join your server without changing it.", downloads: 22_000_000, author: "ViaVersion Team", updated: "2026-11-10", type: "plugin", cats: ["popular"], server: "server", mirror: "viaversion" },
  { slug: "geyser", title: "GeyserMC", description: "Bedrock Edition players on phones and consoles can join your Java server.", downloads: 14_000_000, author: "GeyserMC", updated: "2026-11-02", type: "plugin", cats: ["popular"], server: "server", mirror: "geyser" },
  { slug: "spark", title: "spark", description: "Performance profiler for servers: CPU, memory and tick monitoring with a shareable web viewer.", downloads: 18_000_000, author: "Luck", updated: "2026-10-27", type: "plugin", cats: ["performance", "admin"], server: "server", mirror: "spark" },
  { slug: "chunky", title: "Chunky", description: "Pre-generate chunks quickly and safely so players never wait on world generation.", downloads: 9_900_000, author: "pop4959", updated: "2026-09-29", type: "plugin", cats: ["performance", "world"], server: "server", mirror: "chunky" },
  { slug: "bluemap", title: "BlueMap", description: "A 3D, live web map of your world rendered straight from the server, no client mod needed.", downloads: 3_200_000, author: "TBlueF", updated: "2026-10-15", type: "plugin", cats: ["world"], server: "server", mirror: "bluemap" },
  { slug: "dynmap", title: "Dynmap", description: "A Google-Maps style live web map of your world with player markers and custom areas.", downloads: 17_000_000, author: "mikeprimm", updated: "2026-06-20", type: "plugin", cats: ["world"], server: "server", mirror: "dynmap" },
  { slug: "multiverse-core", title: "Multiverse-Core", description: "Run multiple worlds on one server with portals, per-world settings and fast teleporting.", downloads: 24_000_000, author: "Multiverse Team", updated: "2026-08-02", type: "plugin", cats: ["world"], server: "server", mirror: "multiverse-core" },
  // Mods
  { slug: "jei", title: "Just Enough Items (JEI)", description: "View items and recipes in game; the server half lets players use recipe transfer.", downloads: 280_000_000, author: "mezz", updated: "2026-10-12", type: "mod", cats: ["popular"], server: "both", mirror: "jei" },
  { slug: "jade", title: "Jade", description: "Shows information about what you are looking at: blocks, mobs and machines.", downloads: 95_000_000, author: "Snownee", updated: "2026-10-30", type: "mod", cats: ["popular"], server: "both", mirror: "jade" },
  { slug: "ferritecore", title: "FerriteCore", description: "Memory usage optimizations that cut RAM use of big modpacks on server and client.", downloads: 120_000_000, author: "malte0811", updated: "2026-09-09", type: "mod", cats: ["performance"], server: "both", mirror: "ferrite-core" },
  { slug: "lithium", title: "Lithium", description: "A general-purpose optimization mod for game logic, physics, mob AI and chunk loading.", downloads: 85_000_000, author: "jellysquid3", updated: "2026-11-05", type: "mod", cats: ["performance", "popular"], server: "both", mirror: "lithium", loaders: ["FABRIC", "NEOFORGE", "FORGE"] },
  { slug: "spark-mod", title: "spark", description: "Performance profiler for Fabric, Forge and NeoForge servers with a shareable report.", downloads: 40_000_000, author: "Luck", updated: "2026-10-27", type: "mod", cats: ["performance", "admin"], server: "both", mirror: "spark" },
  { slug: "chunky-mod", title: "Chunky", description: "Pre-generate chunks quickly so exploring never lags the server.", downloads: 25_000_000, author: "pop4959", updated: "2026-09-29", type: "mod", cats: ["performance", "world"], server: "both", mirror: "chunky" },
  { slug: "fabric-api", title: "Fabric API", description: "The essential library most Fabric mods need to run.", downloads: 400_000_000, author: "modmuss50", updated: "2026-11-12", type: "mod", cats: ["popular"], server: "both", mirror: "fabric-api", loaders: ["FABRIC"] },
  { slug: "simple-voice-chat", title: "Simple Voice Chat", description: "Proximity voice chat between players, with groups and an admin API.", downloads: 31_000_000, author: "henkelmax", updated: "2026-10-08", type: "mod", cats: ["popular"], server: "both", mirror: "simple-voice-chat" },
  { slug: "create", title: "Create", description: "Aesthetic technology with rotating machines, trains, contraptions and automation.", downloads: 90_000_000, author: "simibubi", updated: "2026-09-25", type: "mod", cats: ["popular", "world"], server: "both", mirror: "create", loaders: ["FORGE", "NEOFORGE", "FABRIC"] },
  { slug: "ftb-chunks", title: "FTB Chunks", description: "Claim chunks and protect builds with teams, plus a rich in-game map.", downloads: 55_000_000, author: "FTB Team", updated: "2026-08-14", type: "mod", cats: ["admin", "world"], server: "both", mirror: "ftb-chunks" },
  // Modpacks
  { slug: "all-the-mods-10", title: "All the Mods 10", description: "Kitchen-sink modpack with thousands of quests, tech, magic and exploration to play together.", downloads: 38_000_000, author: "ATM Team", updated: "2026-10-20", type: "modpack", cats: ["modpacks", "popular"], server: "both", mirror: "all-the-mods-10", loaders: ["NEOFORGE"] },
  { slug: "better-mc-fabric", title: "Better MC [FABRIC]", description: "A vanilla-plus adventure overhaul: new biomes, dungeons, bosses and quality of life.", downloads: 21_000_000, author: "LunaPixel Studios", updated: "2026-09-12", type: "modpack", cats: ["modpacks", "popular"], server: "both", mirror: "better-mc-fabric-bmc1", loaders: ["FABRIC"] },
  { slug: "fabulously-optimized", title: "Fabulously Optimized", description: "Optimization modpack for Fabric: higher performance with the vanilla look.", downloads: 27_000_000, author: "Fabulously Optimized", updated: "2026-11-01", type: "modpack", cats: ["modpacks", "performance"], server: "both", mirror: "fabulously-optimized", loaders: ["FABRIC"] },
  { slug: "cobblemon-fabric", title: "Cobblemon Official Modpack", description: "Catch, train and battle Pokemon in a ready-to-play multiplayer modpack.", downloads: 17_000_000, author: "Cobblemon", updated: "2026-10-05", type: "modpack", cats: ["modpacks", "popular"], server: "both", mirror: "cobblemon-official-modpack", loaders: ["FABRIC"] },
  { slug: "prominence-2-fabric", title: "Prominence II RPG", description: "A huge fantasy RPG modpack with dungeons, classes, bosses and a story to follow.", downloads: 9_000_000, author: "Artem", updated: "2026-08-30", type: "modpack", cats: ["modpacks"], server: "both", mirror: "prominence-2-rpg", loaders: ["FABRIC"] },
  { slug: "adrenaline", title: "Adrenaline", description: "Performance-first Fabric modpack: higher FPS and TPS with sensible defaults and the vanilla feel.", downloads: 6_000_000, author: "Adrenaline Team", updated: "2026-10-01", type: "modpack", cats: ["modpacks", "performance"], server: "both", mirror: "adrenaline", loaders: ["FABRIC"] },
  // Resource packs
  { slug: "faithful-32x", title: "Faithful 32x", description: "Vanilla textures at double resolution, faithful to the original style.", downloads: 61_000_000, author: "Faithful Team", updated: "2026-10-18", type: "resourcepack", cats: ["popular"], server: "both", mirror: "faithful-32x" },
  { slug: "bare-bones", title: "Bare Bones", description: "A clean, flat redesign of vanilla Minecraft with a bold, minimalist look.", downloads: 24_000_000, author: "RobotPants", updated: "2026-09-01", type: "resourcepack", cats: ["popular"], server: "both", mirror: "bare-bones" },
  { slug: "fresh-animations", title: "Fresh Animations", description: "Smooth, detailed mob animations that bring every creature to life.", downloads: 19_000_000, author: "FreshLX", updated: "2026-10-09", type: "resourcepack", cats: ["popular"], server: "both", mirror: "fresh-animations" },
  { slug: "better-leaves", title: "Better Leaves", description: "Fuller, bushier leaves for every tree with no performance cost.", downloads: 14_000_000, author: "Motschen", updated: "2026-07-22", type: "resourcepack", cats: ["popular"], server: "both", mirror: "better-leaves" },
  { slug: "vanilla-tweaks", title: "Vanilla Tweaks", description: "Small, optional improvements to vanilla textures, sounds and UI that you pick yourself.", downloads: 33_000_000, author: "Vanilla Tweaks", updated: "2026-08-11", type: "resourcepack", cats: ["popular"], server: "both", mirror: "vanilla-tweaks" },
  { slug: "stay-true", title: "Stay True", description: "Higher resolution textures that keep the original look, with extra detail.", downloads: 11_000_000, author: "Stay True Team", updated: "2026-09-27", type: "resourcepack", cats: ["popular"], server: "both", mirror: "stay-true" },
];

const CF_SECTION: Record<ProjectType, string> = { plugin: "bukkit-plugins", mod: "mc-mods", modpack: "modpacks", resourcepack: "texture-packs" };

export const CURATED_CURSEFORGE: readonly (SourceProject & { cats: AddonCategory[]; loaders: string[] })[] = SEEDS.map((s) => ({
  slug: s.slug,
  title: s.title,
  description: s.description,
  downloads: s.downloads,
  icon: null,
  author: s.author,
  updated: `${s.updated}T00:00:00.000Z`,
  categories: s.cats,
  clientSide: s.server === "both" ? "required" : "unsupported",
  serverSide: "required",
  source: "curseforge" as const,
  projectType: s.type,
  ref: s.slug,
  url: `https://www.curseforge.com/minecraft/${CF_SECTION[s.type]}/${s.slug}`,
  mirror: s.mirror,
  cats: s.cats,
  loaders: s.loaders ?? [],
}));

export type BrowseFilter = { projectType: ProjectType; category: AddonCategory; query: string; software: string };

/** The built-in catalog filtered the way the live API would: type, loader, category and a text query. Sorted by downloads. */
export function curatedFor(f: BrowseFilter): SourceProject[] {
  const q = f.query.trim().toLowerCase();
  return CURATED_CURSEFORGE
    .filter((p) => p.projectType === f.projectType)
    .filter((p) => f.projectType === "resourcepack" || p.loaders.length === 0 || p.loaders.includes(f.software))
    .filter((p) => f.category === "popular" || f.category === "modpacks" || p.cats.includes(f.category))
    .filter((p) => !q || p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q) || p.slug.includes(q))
    .sort((a, b) => b.downloads - a.downloads)
    .map(({ cats: _c, loaders: _l, ...rest }) => rest);
}

/** Which project type a tab shows for a category pill: Modpacks always means modpacks. */
export function effectiveType(base: ProjectType, category: AddonCategory, software: string): ProjectType {
  if (category === "modpacks") return isModded(software) ? "modpack" : base;
  return base;
}
