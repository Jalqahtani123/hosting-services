/** Built-in drag-and-drop library used by the Preset Builder. */

export type PresetItemKind = "PLUGIN" | "MOD" | "CONFIG";

export type PresetItem = {
  id: string;
  kind: PresetItemKind;
  name: string;
  description?: string;
  /** Modrinth project slug — resolved automatically by itzg/minecraft-server (MODRINTH_PROJECTS) */
  modrinth?: string;
  /** Direct download URL for a .jar */
  url?: string;
  /** CONFIG: relative file path inside the server directory */
  path?: string;
  /** CONFIG: file contents */
  content?: string;
};

export const BUILTIN_LIBRARY: PresetItem[] = [
  { id: "lib_luckperms", kind: "PLUGIN", name: "LuckPerms", modrinth: "luckperms", description: "Permissions management" },
  { id: "lib_essentialsx", kind: "PLUGIN", name: "EssentialsX", modrinth: "essentialsx", description: "Core commands & kits" },
  { id: "lib_worldedit", kind: "PLUGIN", name: "WorldEdit", modrinth: "worldedit", description: "In-game map editor" },
  { id: "lib_viaversion", kind: "PLUGIN", name: "ViaVersion", modrinth: "viaversion", description: "Newer clients on older servers" },
  { id: "lib_viabackwards", kind: "PLUGIN", name: "ViaBackwards", modrinth: "viabackwards", description: "Older clients on newer servers" },
  { id: "lib_geyser", kind: "PLUGIN", name: "Geyser", modrinth: "geyser", description: "Bedrock players on Java servers" },
  { id: "lib_floodgate", kind: "PLUGIN", name: "Floodgate", modrinth: "floodgate", description: "Bedrock auth for Geyser" },
  { id: "lib_chunky", kind: "PLUGIN", name: "Chunky", modrinth: "chunky", description: "Pre-generate chunks" },
  { id: "lib_spark", kind: "PLUGIN", name: "spark", modrinth: "spark", description: "Performance profiler" },
  { id: "lib_fabric_api", kind: "MOD", name: "Fabric API", modrinth: "fabric-api", description: "Required by most Fabric mods" },
  { id: "lib_lithium", kind: "MOD", name: "Lithium", modrinth: "lithium", description: "Server-side optimisations" },
  { id: "lib_ferritecore", kind: "MOD", name: "FerriteCore", modrinth: "ferrite-core", description: "Memory optimisations" },
  { id: "lib_krypton", kind: "MOD", name: "Krypton", modrinth: "krypton", description: "Network stack optimisations" },
  {
    id: "lib_cfg_pvp",
    kind: "CONFIG",
    name: "PvP-tuned server.properties",
    path: "server.properties.preset",
    content: "pvp=true\ndifficulty=hard\nspawn-protection=0\nview-distance=8\nsimulation-distance=6\n",
    description: "Hard difficulty, no spawn protection",
  },
  {
    id: "lib_cfg_paper_perf",
    kind: "CONFIG",
    name: "Paper performance tweaks",
    path: "config/paper-world-defaults.yml",
    content: "chunks:\n  max-auto-save-chunks-per-tick: 8\nentities:\n  spawning:\n    per-player-mob-spawns: true\n",
    description: "Lower chunk save pressure",
  },
  {
    id: "lib_cfg_motd",
    kind: "CONFIG",
    name: "Welcome MOTD",
    path: "server.properties.preset",
    content: "motd=\\u00a7aWelcome to your new server!\n",
    description: "Green welcome message",
  },
];

export function parsePresetItems(value: unknown): PresetItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is PresetItem => !!v && typeof v === "object" && typeof (v as PresetItem).name === "string")
    .map((v) => ({ ...v, id: String(v.id), kind: (["PLUGIN", "MOD", "CONFIG"].includes(v.kind) ? v.kind : "PLUGIN") as PresetItemKind }));
}
