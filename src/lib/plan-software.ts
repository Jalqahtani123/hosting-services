/** Maps configurator software cards to real server software + version choices (pure). */
import type { Software } from "@prisma/client";
import { BEDROCK_VERSIONS, versionsFor } from "./minecraft";
import type { SoftwareKey } from "./plan-config";

export const SOFTWARE_CARDS: Record<SoftwareKey, { software: Software; bedrockEnabled: boolean; recommended?: boolean }> = {
  PAPER: { software: "PAPER", bedrockEnabled: false, recommended: true },
  PURPUR: { software: "PURPUR", bedrockEnabled: false },
  VANILLA: { software: "VANILLA", bedrockEnabled: false },
  FABRIC: { software: "FABRIC", bedrockEnabled: false },
  FORGE: { software: "FORGE", bedrockEnabled: false },
  BEDROCK_GEYSER: { software: "PAPER", bedrockEnabled: true },
  /** Native Bedrock Dedicated Server (itzg/minecraft-bedrock-server), UDP only — no Java edition involved. */
  BEDROCK: { software: "BEDROCK", bedrockEnabled: false },
  /** Proxies: opt-in via the admin allow-list (see PROXY_SOFTWARE_KEYS); they need backend servers to be useful. */
  VELOCITY: { software: "VELOCITY", bedrockEnabled: false },
  BUNGEECORD: { software: "BUNGEECORD", bedrockEnabled: false },
};

/** Cards shown under "Game Servers" vs "Proxies" in the create flow. */
export const GAME_SERVER_KEYS: SoftwareKey[] = ["PAPER", "PURPUR", "VANILLA", "FABRIC", "FORGE", "BEDROCK_GEYSER", "BEDROCK"];
export const PROXY_KEYS: SoftwareKey[] = ["VELOCITY", "BUNGEECORD"];

export const CURATED_VERSIONS = ["1.21.11", "1.21.8", "1.21.4", "1.20.4", "1.19.4", "1.8.8"];

/** Curated version dropdown filtered by what the underlying software ships (1.8.8 only on Paper/Vanilla, never with Geyser). */
export function versionsForKey(key: SoftwareKey): string[] {
  const { software, bedrockEnabled } = SOFTWARE_CARDS[key];
  if (software === "BEDROCK") return [...BEDROCK_VERSIONS];
  const ok = new Set(versionsFor(software));
  if (software === "VELOCITY" || software === "BUNGEECORD") return versionsFor(software);
  return CURATED_VERSIONS.filter((v) => (v === "1.8.8" ? !bedrockEnabled && (software === "PAPER" || software === "VANILLA") : ok.has(v)));
}

const DIRECT_KEYS: SoftwareKey[] = ["PAPER", "PURPUR", "VANILLA", "FABRIC", "FORGE", "BEDROCK", "VELOCITY", "BUNGEECORD"];

/**
 * Maps a stored software value (plus the preset's edition, when known) to its configurator card.
 * PAPER with a Bedrock edition is the Geyser card. NEOFORGE has no configurator card yet, so it stays null.
 */
export function softwareKeyFor(software: string, edition?: "JAVA" | "BEDROCK"): SoftwareKey | null {
  if (software === "PAPER" && edition === "BEDROCK") return "BEDROCK_GEYSER";
  return DIRECT_KEYS.find((k) => k === software) ?? null;
}
