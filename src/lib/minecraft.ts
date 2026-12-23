import type { Edition, Software } from "@prisma/client";

export const SOFTWARE_INFO: Record<
  Software,
  { label: string; edition: Edition; description: string; dockerType: string; kind: "server" | "proxy" | "bedrock" }
> = {
  VANILLA: { label: "Vanilla", edition: "JAVA", description: "Official Mojang server", dockerType: "VANILLA", kind: "server" },
  PAPER: { label: "Paper", edition: "JAVA", description: "High-performance Bukkit/Spigot fork", dockerType: "PAPER", kind: "server" },
  PURPUR: { label: "Purpur", edition: "JAVA", description: "Paper fork with extra gameplay config", dockerType: "PURPUR", kind: "server" },
  VELOCITY: { label: "Velocity", edition: "JAVA", description: "Modern high-performance proxy", dockerType: "VELOCITY", kind: "proxy" },
  BUNGEECORD: { label: "BungeeCord", edition: "JAVA", description: "Legacy proxy for older networks", dockerType: "BUNGEECORD", kind: "proxy" },
  FORGE: { label: "Forge", edition: "JAVA", description: "Classic mod loader", dockerType: "FORGE", kind: "server" },
  FABRIC: { label: "Fabric", edition: "JAVA", description: "Lightweight mod loader", dockerType: "FABRIC", kind: "server" },
  NEOFORGE: { label: "NeoForge", edition: "JAVA", description: "Community fork of Forge", dockerType: "NEOFORGE", kind: "server" },
  BEDROCK: { label: "Bedrock Dedicated", edition: "BEDROCK", description: "Official Bedrock Dedicated Server", dockerType: "BEDROCK", kind: "bedrock" },
};

export const JAVA_SOFTWARE: Software[] = ["VANILLA", "PAPER", "PURPUR", "VELOCITY", "BUNGEECORD", "FORGE", "FABRIC", "NEOFORGE"];

/** Proxies route players to backend servers; they have no world, server.properties, eula.txt, TPS or plugin/mod loaders of a game server. */
export function isProxy(software: string | null | undefined): boolean {
  return software === "VELOCITY" || software === "BUNGEECORD";
}
export const BEDROCK_SOFTWARE: Software[] = ["BEDROCK"];

/** Every supported Java release, newest first (1.8.9 → 1.21.11). */
export const JAVA_VERSIONS: string[] = [
  "1.21.11", "1.21.10", "1.21.9", "1.21.8", "1.21.7", "1.21.6", "1.21.5", "1.21.4", "1.21.3", "1.21.1", "1.21",
  "1.20.6", "1.20.4", "1.20.2", "1.20.1",
  "1.19.4", "1.19.2",
  "1.18.2",
  "1.17.1",
  "1.16.5",
  "1.15.2",
  "1.14.4",
  "1.13.2",
  "1.12.2",
  "1.11.2",
  "1.10.2",
  "1.9.4",
  "1.8.9",
];

/** Static fallback: ids published on PaperMC Fill (3.5.1 is RECOMMENDED, Java 21). The first entry is the default. */
export const VELOCITY_VERSIONS = ["3.5.1", "3.4.0", "3.3.0-SNAPSHOT"];

/** mc-image-helper's `--version` grammar for install-paper. */
const VELOCITY_ID = /^\d+\.\d+(\.\d+)?(-SNAPSHOT|-pre\d+)?$/;

/**
 * The concrete Fill id to inject as VELOCITY_VERSION, or null (= let the image pick the newest stable build).
 * The legacy stored id "3.3.0" is not published on Fill (only 3.3.0-SNAPSHOT). Nothing unvalidated is ever returned.
 */
export function normalizeVelocityVersion(version: string | null | undefined): string | null {
  const v = (version ?? "").trim();
  if (v === "3.3.0") return "3.3.0-SNAPSHOT";
  return VELOCITY_ID.test(v) ? v : null;
}
/** BungeeCord has one rolling build line; the image always downloads the newest build. */
export const BUNGEECORD_VERSIONS = ["latest"];
export const BEDROCK_VERSIONS = ["LATEST", "1.21.120", "1.21.100", "1.21.80", "1.21.50"];

function compareMc(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Version list filtered to what each server software actually ships. */
export function versionsFor(software: Software): string[] {
  switch (software) {
    case "VELOCITY":
      return VELOCITY_VERSIONS;
    case "BUNGEECORD":
      return BUNGEECORD_VERSIONS;
    case "BEDROCK":
      return BEDROCK_VERSIONS;
    case "FABRIC":
      return JAVA_VERSIONS.filter((v) => compareMc(v, "1.14") >= 0);
    case "NEOFORGE":
      return JAVA_VERSIONS.filter((v) => compareMc(v, "1.20.1") >= 0);
    case "PURPUR":
      return JAVA_VERSIONS.filter((v) => compareMc(v, "1.14") >= 0);
    case "PAPER":
      return JAVA_VERSIONS.filter((v) => compareMc(v, "1.8.8") >= 0);
    default:
      return JAVA_VERSIONS;
  }
}

export function defaultPort(software: Software): number {
  if (software === "BEDROCK") return 19132;
  if (isProxy(software)) return 25577;
  return 25565;
}

export const QUICK_COMMANDS = [
  { label: "/op", command: "op ", needsArg: true },
  { label: "/whitelist on", command: "whitelist on" },
  { label: "/save-all", command: "save-all" },
  { label: "/tps", command: "tps" },
  { label: "/list", command: "list" },
  { label: "/say", command: "say ", needsArg: true },
];

/** Parses "There are 2 of a max of 20 players online: Steve, Alex" (vanilla / Paper `list`). */
export function parseListOutput(out: string): { online: number; max: number; names: string[] } | null {
  const clean = out.replace(/§./g, "");
  const m = clean.match(/There are (\d+) (?:of a max of|\/) ?(\d+) players online:?\s*(.*)/i);
  if (!m) return null;
  const names = m[3]
    .split(/[,\n]/)
    .map((n) => n.replace(/^.*?:\s*/, "").trim())
    .filter((n) => /^[A-Za-z0-9_.]{2,16}$/.test(n));
  return { online: Number(m[1]), max: Number(m[2]), names };
}
