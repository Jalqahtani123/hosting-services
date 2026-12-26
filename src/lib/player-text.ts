/**
 * Which console lines a player wrote or controls (pure, client-safe). One definition shared by the console's Chat filter and the
 * log diagnoser, so a player can't type a trigger word into chat, a command, a kick reason or a death message and get a finding.
 * Two layers. (1) A denylist of player-written shapes (isPlayerText). (2) For the weak, easy-to-type signals ("Killed", "OOMKilled", exit code 137)
 * an allowlist (isRuntimeLine): they only count on lines shaped like the runtime, the kernel or a start-script wrapper, or on ERROR / SEVERE / FATAL
 * lines of the server logger. Player-chosen text can show up at INFO in many ways (whispers, name tags, death messages), so the denylist alone can't win.
 * Residual risk, accepted: a plugin that echoes player text in its own ERROR-level line is read as the server's own line.
 */

/** vanilla/Paper chat: "<Name> message" (optionally prefixed by the log header) or "[Not Secure] <Name> ..." (group 3 is the name) */
export const CHAT_RE = /(^|\]:?\s|\] )(\[Not Secure\] )?<([^<>\s]{1,32})> /;

const JAVA_PSEUDO_NAMES = new Set(["init", "clinit", "null"]);
const RE_PREFIX = /^(?:\s{0,3}\[[^\]\n]{0,60}\][:\s]{0,3}){0,4}/;
const RE_LOUD = /\b(?:WARN(?:ING)?|ERROR|SEVERE|FATAL)\b/;
// words that start a log message (not a player name) before a colon
const RE_NOT_A_NAME = /^(?:Error|Exception|Failed|Failure|Caused|Reason|Warning|Warn|Fatal|Missing|Config|Configuration|Info|Cause|Unknown|Could|Cannot|Unable|Invalid|Problem|Severe|Note|Debug)\s{0,2}:/i;
const RE_DEATH = /^(?!(?:Server|Container|Java|Process|System|Docker|JVM)\b)(?:[A-Za-z0-9_]{1,16} (?:was|were|died|drowned|fell|burned|starved|suffocated|tried|walked|hit|experienced|withered|went|discovered|blew|got)\b|Named entity\b)/;
// lines whose text after the colon is chosen by the player (a command, a kick or disconnect reason, a name)
const RE_PLAYER_CONTROLLED = /^[A-Za-z0-9_]{1,16}(?:\[[^\]]{0,60}\])? (?:whispers|tells|says|issued server command:|was kicked|joined the game|left the game)|^Disconnecting [^:\n]{1,120}:|^UUID of player [A-Za-z0-9_]{1,16} is |^[A-Za-z0-9_]{1,16}\[\/?[^\]]{0,60}\] logged in with entity id/;

/** True for chat, say / Rcon echoes, death messages and other lines a player controls. Server-level WARN / ERROR lines are never chat. */
export function isPlayerText(line: string): boolean {
  const l = line.slice(0, 400);
  const prefix = l.match(RE_PREFIX)?.[0] ?? "";
  const body = l.slice(prefix.length);
  if (RE_PLAYER_CONTROLLED.test(body) || /\blost connection:/.test(body.slice(0, 200))) return true;
  const head = header(l);
  if (RE_LOUD.test(head)) return false;
  // "[Admin] Steve: message" (Essentials-style chat): a bracket tag after the log header, then a name and a colon
  if (/\[[^\]]{1,24}\]/.test(prefix.slice(head.length)) && /^[A-Za-z0-9_]{1,16}\s{0,2}:\s/.test(body) && !RE_NOT_A_NAME.test(body)) return true;
  if (/Chat Thread/.test(l.slice(0, 80)) || /\[(?:Server|Not Secure|Rcon)\]/.test(prefix)) return true;
  const chat = CHAT_RE.exec(l);
  if (chat && !JAVA_PSEUDO_NAMES.has(chat[3])) return true;
  const bare = body.match(/^<([^>\s]{1,32})>/);
  return (!!bare && !JAVA_PSEUDO_NAMES.has(bare[1])) || RE_DEATH.test(body);
}

const RE_LEVEL_WORD = /\b(?:INFO|WARN(?:ING)?|ERROR|SEVERE|FATAL|DEBUG|TRACE)\b/;
const RE_GROUP = /\s{0,3}(?:\d{1,2}:\d{2}:\d{2}\s{1,3})?\[[^\]\n]{0,60}\]/y;

/**
 * The real log header of a line: the leading bracket groups up to the one that carries the level or is followed by a colon
 * ("[12:00:00] [Server thread/INFO]:", "[12:00:00 ERROR]:", "12:00:00 [SEVERE]"). Bracket tags later in the message are not part of it,
 * so "[...INFO]: [ERROR] text" is an INFO line. "" when the line has no header (stack trace, shell output).
 */
function header(l: string): string {
  const s = l.slice(0, 400);
  let pos = 0;
  for (let n = 0; n < 3; n++) {
    RE_GROUP.lastIndex = pos;
    const m = RE_GROUP.exec(s);
    if (!m) break;
    pos = m.index + m[0].length;
    if (s[pos] === ":" || RE_LEVEL_WORD.test(m[0])) return s.slice(0, pos);
  }
  return s.slice(0, pos);
}

/** True when the line is at INFO / DEBUG / TRACE level, where a bare keyword may have been typed by a player. */
export const isInfoLevel = (line: string): boolean => /\b(?:INFO|DEBUG|TRACE)\b/.test(header(line));

/** The server's own INFO sentences that matter (everything else weak at INFO level is ignored). */
const RE_CANONICAL_INFO = /^(?:You need to agree to the EULA|Failed to (?:load|save) eula\.txt|\[[A-Za-z0-9_.-]{1,40}\] [^\n]{0,200}?\bDisabling(?: plugin)? (?:due to|because of) missing (?:dependency|plugin)\b)/;

/** A line for the detectors that read a keyword: INFO-level lines count only when they are one of the server's own known sentences. */
export function trustedLine(line: string): string {
  if (!isInfoLevel(line)) return line;
  // Forge, NeoForge and Fabric put a logger tag after the level ("[minecraft/DedicatedServer]:", "(Minecraft)", "[STDOUT]:"), so up to two of them are skipped
  let rest = line.slice(header(line).length).replace(/^[:\s]+/, "");
  for (let n = 0; n < 3; n++) {
    if (RE_CANONICAL_INFO.test(rest)) return line;
    rest = rest.replace(RE_LOGGER_TAG, "");
  }
  return "";
}

const RE_LOGGER_TAG = /^(?:\[[^\]\n]{1,80}\]|\([^)\n]{1,40}\))\s{0,3}:?\s{0,3}/;

const RE_TS = "(?:\\[\\s*\\d+\\.\\d+\\]\\s*|\\[\\d{1,2}:\\d{2}:\\d{2}\\]\\s*)?";
const RE_RUNTIME_SHAPES = new RegExp(
  `^\\s*${RE_TS}(?:Killed\\s*$|(?:\\S{1,80}: )?line \\d{1,5}:\\s+\\d{1,8}\\s+Killed\\b|Out of memory: Kill(?:ed)? process \\d|Memory cgroup out of memory|oom-kill:|OOMKilled: the server was killed by the system|(?:\\[[^\\]]{1,20}\\]\\s*)?(?:Container|Process|Server)(?: \\w+)? (?:exited|finished) with (?:exit )?(?:code|status) 137\\b)`,
);

/** The allowlist for oom-killed / exit-137: runtime, kernel and wrapper shapes, or an ERROR / SEVERE / FATAL line from the server logger. */
export function isRuntimeLine(line: string): boolean {
  return RE_RUNTIME_SHAPES.test(line.slice(0, 400)) || /\b(?:ERROR|SEVERE|FATAL)\b/.test(header(line));
}
