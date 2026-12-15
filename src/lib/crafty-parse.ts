/** Pure helpers for Crafty Controller API payloads (kept separate so they can be unit-tested). */

export type CraftyServer = {
  id: string;
  name: string;
  type: string;
  version: string;
  running: boolean;
  crashed: boolean;
  cpuPercent: number;
  memMb: number;
  memPercent: number;
  players: number;
  maxPlayers: number;
  playerNames: string[];
  port: number | null;
  worldSize: string | null;
  startedAt: string | null;
  /** Stored startup command (JVM flags) as Crafty reports it; null when not exposed */
  executionCommand: string | null;
};

/** Crafty reports memory as strings like "1.5GB", "512MB" or "0". */
export function parseMem(value: unknown): number {
  if (typeof value === "number") return value;
  const m = String(value ?? "").trim().match(/^([\d.]+)\s*([KMGT]?)i?B?$/i);
  if (!m) return 0;
  const n = Number(m[1]);
  const unit = m[2].toUpperCase();
  const mult = unit === "T" ? 1024 * 1024 : unit === "G" ? 1024 : unit === "M" ? 1 : unit === "K" ? 1 / 1024 : 1 / (1024 * 1024);
  return Math.round(n * mult);
}

/** Player lists arrive as arrays, JSON strings or Python-style "['a', 'b']" strings. */
export function parsePlayers(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  const s = String(value ?? "").trim();
  if (!s || s === "[]" || s === "False") return [];
  return s
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((x) => x.trim().replace(/^['"]|['"]$/g, ""))
    .filter(Boolean);
}

const bool = (v: unknown) => v === true || v === "true" || v === 1 || v === "True";

export function normalizeCraftyServer(server: Record<string, unknown>, stats: Record<string, unknown> | null): CraftyServer {
  const s = stats ?? {};
  const names = parsePlayers(s.players);
  return {
    id: String(server.server_id ?? server.server_uuid ?? server.id ?? ""),
    name: String(server.server_name ?? server.name ?? "Unnamed server"),
    type: String(server.type ?? server.server_type ?? "minecraft-java"),
    version: String(s.version ?? server.version ?? "-"),
    running: bool(s.running),
    crashed: bool(s.crashed),
    cpuPercent: Number(s.cpu ?? 0) || 0,
    memMb: parseMem(s.mem),
    memPercent: Number(s.mem_percent ?? 0) || 0,
    players: Number(s.online ?? names.length) || 0,
    maxPlayers: Number(s.max ?? 0) || 0,
    playerNames: names,
    port: s.server_port != null ? Number(s.server_port) : server.server_port != null ? Number(server.server_port) : null,
    worldSize: s.world_size != null ? String(s.world_size) : null,
    startedAt: s.started != null && s.started !== "False" ? String(s.started) : null,
    executionCommand: typeof server.execution_command === "string" ? server.execution_command : null,
  };
}

/** Crafty returns the latest N log lines; find how many of them we already saw (longest overlap). */
export function newLines(prev: string[], next: string[]): string[] {
  for (let k = Math.min(prev.length, next.length); k > 0; k--) {
    let match = true;
    for (let i = 0; i < k; i++) {
      if (prev[prev.length - k + i] !== next[i]) {
        match = false;
        break;
      }
    }
    if (match) return next.slice(k);
  }
  return next;
}

