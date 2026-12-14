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

export const DEFAULT_PROPERTIES = `#Minecraft server properties
motd=A Minecraft Server
gamemode=survival
difficulty=easy
max-players=20
white-list=false
enforce-whitelist=false
pvp=true
online-mode=true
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
