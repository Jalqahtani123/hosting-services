/** server.properties parsing that preserves comments and ordering. */

export function parseProperties(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("!")) continue;
    const idx = line.search(/[=:]/);
    if (idx === -1) {
      out[line] = "";
      continue;
    }
    out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return out;
}

export function updateProperties(text: string, updates: Record<string, string>): string {
  const pending = new Map(Object.entries(updates));
  const lines = text.split(/\r?\n/).map((raw) => {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("!")) return raw;
    const idx = line.search(/[=:]/);
    const key = (idx === -1 ? line : line.slice(0, idx)).trim();
    if (pending.has(key)) {
      const v = pending.get(key)!;
      pending.delete(key);
      return `${key}=${v}`;
    }
    return raw;
  });
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  for (const [k, v] of pending) lines.push(`${k}=${v}`);
  return lines.join("\n") + "\n";
}

/** Hard cap for the max-players property: the server's enforced maxPlayers (null = legacy server, only the 1–500 editor range applies). */
export function clampMaxPlayers(value: unknown, cap: number | null | undefined): number {
  const n = Math.floor(Number(value));
  const base = Number.isFinite(n) && n >= 1 ? n : 1;
  const hi = cap && cap >= 1 ? Math.floor(cap) : 500;
  return Math.min(base, hi);
}

/** Applies the max-players cap to a property map (used by every write path: provisioning, editor save, templates). */
export function capMaxPlayers(updates: Record<string, string>, cap: number | null | undefined): Record<string, string> {
  if (!cap || updates["max-players"] === undefined) return updates;
  return { ...updates, "max-players": String(clampMaxPlayers(updates["max-players"], cap)) };
}

export const DEFAULT_PROPERTIES = `#Minecraft server properties
motd=A Minecraft Server
gamemode=survival
difficulty=easy
max-players=20
white-list=false
enforce-whitelist=false
pvp=true
online-mode=true
server-ip=
broadcast-rcon-to-ops=false
view-distance=10
simulation-distance=10
spawn-protection=16
allow-flight=false
hardcore=false
enable-command-block=false
level-name=world
level-seed=
server-port=25565
`;

/** Fields surfaced by the visual editor. */
export const EDITABLE_PROPERTIES = [
  { key: "motd", label: "MOTD", type: "text" },
  { key: "gamemode", label: "Gamemode", type: "select", options: ["survival", "creative", "adventure", "spectator"] },
  { key: "difficulty", label: "Difficulty", type: "select", options: ["peaceful", "easy", "normal", "hard"] },
  { key: "max-players", label: "Max players", type: "range", min: 1, max: 500 },
  { key: "view-distance", label: "View distance", type: "range", min: 2, max: 32 },
  { key: "simulation-distance", label: "Simulation distance", type: "range", min: 2, max: 32 },
  { key: "spawn-protection", label: "Spawn protection", type: "range", min: 0, max: 64 },
  { key: "white-list", label: "Whitelist", type: "toggle" },
  { key: "pvp", label: "PvP", type: "toggle" },
  { key: "online-mode", label: "Online mode (off = cracked)", type: "toggle" },
  { key: "allow-flight", label: "Allow flight", type: "toggle" },
  { key: "hardcore", label: "Hardcore", type: "toggle" },
  { key: "enable-command-block", label: "Command blocks", type: "toggle" },
  { key: "level-seed", label: "Level seed", type: "text" },
] as const;

/** Plain-English explanations shown under each setting. */
export const PROPERTY_HELP: Record<string, string> = {
  motd: "The message under your server name in the multiplayer list. Use MOTD Studio for colors.",
  gamemode: "What new players start in. Survival = normal play, Creative = unlimited blocks & flying.",
  difficulty: "How dangerous mobs are. Peaceful has no hostile mobs at all.",
  "max-players": "How many people can be online at the same time.",
  "view-distance": "How far players can see (in chunks). Lower = less lag, higher = prettier.",
  "simulation-distance": "How far from players mobs move and crops grow. Lower = less lag.",
  "spawn-protection": "Blocks around spawn only operators can break. 0 turns it off (common on PvP servers).",
  "white-list": "Only players on the whitelist can join, great for private servers with friends.",
  pvp: "Lets players damage each other.",
  "online-mode": "On = only real Minecraft accounts can join (safe). Off = cracked accounts can join too, use an auth plugin!",
  "allow-flight": "Stops players being kicked for flying. Turn on if you use flying plugins or mods.",
  hardcore: "Players are banned to spectator mode when they die.",
  "enable-command-block": "Allows command blocks (used by map makers).",
  "level-seed": "The seed used when a new world is generated. Changing it only affects new worlds.",
};
