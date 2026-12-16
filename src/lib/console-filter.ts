import type { Group } from "./console-groups";

/** Pure console helpers: filter pills and Tab-autocomplete of online player names (unit-tested). */

export type ConsoleFilter = "all" | "errors" | "warnings" | "chat" | "joins";
export const CONSOLE_FILTERS: { id: ConsoleFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "errors", label: "Errors" },
  { id: "warnings", label: "Warnings" },
  { id: "chat", label: "Chat" },
  { id: "joins", label: "Joins" },
];

/** The panel's own RCON polling (player list, TPS) makes the server log "Thread RCON Client … started / shutting down"; customers never need to see it. */
const RCON_NOISE_RE = /Thread RCON Client\b.*\b(started|shutting down)\s*$/i;
export function isRconNoise(text: string): boolean {
  return RCON_NOISE_RE.test(text.trim());
}

/**
 * Internal startup chatter and Paper's update banner. Hidden from the default customer console view and shown again with
 * the "Show raw system logs" toggle (the log file itself is never altered).
 */
const SYSTEM_NOISE_RES = [
  /Starting GS4 status listener/i,
  /Thread Query Listener started/i,
  /Starting remote control listener/i,
  /Thread RCON Listener started/i,
  /RCON running on [^\s:]+:\d+/i,
  /You are \d+ (release|version|build)s? behind/i,
  /Download the new (Paper |server )?(version|build)s? at\b/i,
];
export function isSystemNoise(text: string): boolean {
  const t = text.trim();
  return isRconNoise(t) || SYSTEM_NOISE_RES.some((re) => re.test(t));
}

const JOIN_RE = /(joined|left) the game/i;
// vanilla/Paper chat: "<Name> message" (optionally prefixed by the log header) or "[Not Secure] <Name> …"
const CHAT_RE = /(^|\]:?\s|\] )(\[Not Secure\] )?<[^<>\s]{1,32}> /;

export function isJoinLine(text: string): boolean {
  return JOIN_RE.test(text);
}
export function isChatLine(level: string, text: string): boolean {
  return level === "chat" || CHAT_RE.test(text);
}

export function matchesFilter(g: Pick<Group, "level" | "head">, filter: ConsoleFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "errors":
      return g.level === "error";
    case "warnings":
      return g.level === "warn";
    case "chat":
      return isChatLine(g.head.level, g.head.text);
    case "joins":
      return isJoinLine(g.head.text);
  }
}

export function filterCounts(groups: Pick<Group, "level" | "head">[]): Record<ConsoleFilter, number> {
  const c: Record<ConsoleFilter, number> = { all: groups.length, errors: 0, warnings: 0, chat: 0, joins: 0 };
  for (const g of groups) {
    (["errors", "warnings", "chat", "joins"] as const).forEach((f) => {
      if (matchesFilter(g, f)) c[f] += 1;
    });
  }
  return c;
}

export const QUICK_COMMANDS: { label: string; cmd: string; arg?: boolean }[] = [
  { label: "/say", cmd: "say ", arg: true },
  { label: "/list", cmd: "list" },
  { label: "/tps", cmd: "tps" },
  { label: "/save-all", cmd: "save-all" },
  { label: "/whitelist on", cmd: "whitelist on" },
  { label: "/spark profiler", cmd: "spark profiler start" },
  { label: "/timings report", cmd: "timings report" },
  { label: "/plugins", cmd: "plugins" },
  { label: "whitelist list", cmd: "whitelist list" },
  { label: "time set day", cmd: "time set day" },
  { label: "weather clear", cmd: "weather clear" },
];

/**
 * Tab completion for the last word of the command against online player names (case-insensitive prefix).
 * Repeated Tab (same `cycle` base) walks through all matches. Returns null when nothing matches.
 */
export function completePlayer(cmd: string, names: string[], cycle = 0): { value: string; matches: string[] } | null {
  const m = /^(.*?)(\S*)$/s.exec(cmd);
  if (!m) return null;
  const [, head, word] = m;
  if (!head && !word) return null;
  const wordLc = word.toLowerCase();
  const matches = names.filter((n) => n.toLowerCase().startsWith(wordLc)).sort((a, b) => a.localeCompare(b));
  if (!matches.length) return null;
  // a bare command with no argument yet ("say") must not be replaced by a player name
  if (!head && word) return null;
  const pick = matches[((cycle % matches.length) + matches.length) % matches.length];
  return { value: `${head}${pick}`, matches };
}
