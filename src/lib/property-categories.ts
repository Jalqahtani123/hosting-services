/** Groups server.properties keys into the sections of the Properties editor (pure). */

export type PropertyCategory = "gameplay" | "world" | "network" | "performance" | "other";

export const CATEGORY_LABELS: Record<PropertyCategory, string> = {
  gameplay: "Gameplay",
  world: "World & Difficulty",
  network: "Network & Whitelist",
  performance: "Performance",
  other: "Other",
};

export const CATEGORY_ORDER: readonly PropertyCategory[] = ["gameplay", "world", "network", "performance", "other"];

const KEYS: Record<Exclude<PropertyCategory, "other">, readonly string[]> = {
  gameplay: ["gamemode", "force-gamemode", "pvp", "allow-flight", "enable-command-block", "spawn-monsters", "spawn-animals", "spawn-npcs", "player-idle-timeout", "op-permission-level", "function-permission-level"],
  world: ["difficulty", "hardcore", "level-seed", "level-name", "level-type", "generate-structures", "allow-nether", "spawn-protection", "max-world-size", "generator-settings"],
  network: ["motd", "max-players", "white-list", "enforce-whitelist", "online-mode", "server-port", "server-ip", "enable-query", "query.port", "prevent-proxy-connections", "enforce-secure-profile", "hide-online-players", "enable-status"],
  performance: ["view-distance", "simulation-distance", "max-tick-time", "network-compression-threshold", "entity-broadcast-range-percentage", "sync-chunk-writes", "rate-limit"],
};

const LOOKUP = new Map<string, PropertyCategory>(
  (Object.entries(KEYS) as [PropertyCategory, readonly string[]][]).flatMap(([cat, keys]) => keys.map((k) => [k, cat] as const)),
);

/** The section a key belongs to; unknown keys land in "other". Keys are matched ignoring case and surrounding spaces. */
export function categoryOf(key: string): PropertyCategory {
  return LOOKUP.get(key.trim().toLowerCase()) ?? "other";
}

export type PropertyGroup = { id: PropertyCategory; label: string; keys: string[] };

/** Keys split into sections in a fixed order. Empty sections are left out, duplicates dropped, input order kept inside a section. */
export function groupProperties(keys: readonly string[]): PropertyGroup[] {
  const seen = new Set<string>();
  const buckets = new Map<PropertyCategory, string[]>();
  for (const key of keys) {
    if (seen.has(key)) continue;
    seen.add(key);
    const cat = categoryOf(key);
    buckets.set(cat, [...(buckets.get(cat) ?? []), key]);
  }
  return CATEGORY_ORDER.filter((id) => buckets.has(id)).map((id) => ({ id, label: CATEGORY_LABELS[id], keys: buckets.get(id)! }));
}

/** Keys the customer can never change from the panel: the assigned port and the plan's player cap. */
export const LOCKED_PROPERTY_KEYS: readonly string[] = ["server-port", "max-players"];

export function isLockedProperty(key: string): boolean {
  return LOCKED_PROPERTY_KEYS.includes(key.trim().toLowerCase());
}
