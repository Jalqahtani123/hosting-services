/** Minecraft legacy formatting codes (&a, &l …) for the MOTD Studio — pure, shared by server & browser. */

export const COLOR_CODES: { code: string; name: string; hex: string }[] = [
  { code: "0", name: "Black", hex: "#000000" },
  { code: "1", name: "Dark Blue", hex: "#0000AA" },
  { code: "2", name: "Dark Green", hex: "#00AA00" },
  { code: "3", name: "Dark Aqua", hex: "#00AAAA" },
  { code: "4", name: "Dark Red", hex: "#AA0000" },
  { code: "5", name: "Dark Purple", hex: "#AA00AA" },
  { code: "6", name: "Gold", hex: "#FFAA00" },
  { code: "7", name: "Gray", hex: "#AAAAAA" },
  { code: "8", name: "Dark Gray", hex: "#555555" },
  { code: "9", name: "Blue", hex: "#5555FF" },
  { code: "a", name: "Green", hex: "#55FF55" },
  { code: "b", name: "Aqua", hex: "#55FFFF" },
  { code: "c", name: "Red", hex: "#FF5555" },
  { code: "d", name: "Light Purple", hex: "#FF55FF" },
  { code: "e", name: "Yellow", hex: "#FFFF55" },
  { code: "f", name: "White", hex: "#FFFFFF" },
];

export const FORMAT_CODES: { code: string; name: string }[] = [
  { code: "l", name: "Bold" },
  { code: "o", name: "Italic" },
  { code: "n", name: "Underline" },
  { code: "m", name: "Strikethrough" },
  { code: "k", name: "Obfuscated" },
  { code: "r", name: "Reset" },
];

export type MotdSegment = { text: string; color: string; bold: boolean; italic: boolean; underline: boolean; strike: boolean; obfuscated: boolean };

const COLOR_BY_CODE = Object.fromEntries(COLOR_CODES.map((c) => [c.code, c.hex]));

/** Splits "&aHello &lWorld" (or §-codes) into styled segments, the way the multiplayer list renders it. */
export function parseMotd(input: string, defaultColor = "#AAAAAA"): MotdSegment[] {
  const out: MotdSegment[] = [];
  let style: Omit<MotdSegment, "text"> = { color: defaultColor, bold: false, italic: false, underline: false, strike: false, obfuscated: false };
  let buf = "";
  const flush = () => {
    if (buf) out.push({ text: buf, ...style });
    buf = "";
  };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1]?.toLowerCase();
    if ((ch === "&" || ch === "§") && next && /[0-9a-fk-or]/.test(next)) {
      flush();
      if (COLOR_BY_CODE[next]) style = { color: COLOR_BY_CODE[next], bold: false, italic: false, underline: false, strike: false, obfuscated: false };
      else if (next === "l") style = { ...style, bold: true };
      else if (next === "o") style = { ...style, italic: true };
      else if (next === "n") style = { ...style, underline: true };
      else if (next === "m") style = { ...style, strike: true };
      else if (next === "k") style = { ...style, obfuscated: true };
      else if (next === "r") style = { color: defaultColor, bold: false, italic: false, underline: false, strike: false, obfuscated: false };
      i++;
      continue;
    }
    buf += ch;
  }
  flush();
  return out;
}

/** Removes all formatting codes (for length checks and plain previews). */
export function stripMotd(input: string): string {
  return input.replace(/[&§][0-9a-fk-or]/gi, "");
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Closest of the 16 classic colors — works on every server version, unlike hex colors. */
export function nearestColorCode(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  const max = Math.max(r, g, b);
  // Colorful targets never snap to black/gray/white — keeps gradients vivid.
  const colorful = max > 0 && (max - Math.min(r, g, b)) / max > 0.25;
  let best = "f";
  let bestDist = Infinity;
  for (const c of COLOR_CODES) {
    if (colorful && ["0", "7", "8", "f"].includes(c.code)) continue;
    const [cr, cg, cb] = hexToRgb(c.hex);
    const d = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = c.code;
    }
  }
  return best;
}

/** Colors each letter along a gradient between two colors using the nearest classic color codes. */
export function gradientText(text: string, from: string, to: string, bold = false): string {
  const [r1, g1, b1] = hexToRgb(from);
  const [r2, g2, b2] = hexToRgb(to);
  const chars = [...text];
  let last = "";
  let out = "";
  chars.forEach((ch, i) => {
    if (ch === " ") {
      out += ch;
      return;
    }
    const t = chars.length <= 1 ? 0 : i / (chars.length - 1);
    const mix = (a: number, b: number) => Math.round(a + (b - a) * t);
    const hex = `#${[mix(r1, r2), mix(g1, g2), mix(b1, b2)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    const code = nearestColorCode(hex);
    if (code !== last) {
      out += `&${code}${bold ? "&l" : ""}`;
      last = code;
    }
    out += ch;
  });
  return out;
}

/** Escapes one value for a .properties file: backslash, § and every non-ASCII character become \\uXXXX (safe for any server file encoding). */
function escapeProp(s: string): string {
  let out = "";
  const text = s.replace(/&([0-9a-fk-or])/gi, "§$1");
  // Properties.load drops leading whitespace of a value, so the padding of a centred line (and trailing spaces) is written as \u0020.
  const lead = text.length - text.trimStart().length;
  const trail = text.length - text.trimEnd().length;
  let i = 0;
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    const edge = ch === " " && (i < lead || i >= text.length - trail);
    i += ch.length;
    if (edge) out += "\\u0020";
    else if (ch === "\\") out += "\\\\";
    else if (c > 0x7e || c < 0x20) out += ch.split("").map((u) => `\\u${u.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`).join("");
    else out += ch;
  }
  return out;
}

/** "&aLine 1" + "&eLine 2" → value for server.properties (escaped § and \n). */
export function toPropertiesMotd(line1: string, line2: string): string {
  return line2.trim() ? `${escapeProp(line1)}\\n${escapeProp(line2)}` : escapeProp(line1);
}

/** server.properties motd value → two editable lines using & codes. */
export function fromPropertiesMotd(value: string): [string, string] {
  const lines: string[] = [""];
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch !== "\\") {
      lines[lines.length - 1] += ch === "\n" ? "" : ch;
      if (ch === "\n") lines.push("");
      continue;
    }
    const next = value[i + 1];
    if (next === "u" && /^[0-9a-fA-F]{4}$/.test(value.slice(i + 2, i + 6))) {
      lines[lines.length - 1] += String.fromCharCode(parseInt(value.slice(i + 2, i + 6), 16));
      i += 5;
    } else if (next === "n") {
      lines.push("");
      i++;
    } else if (next !== undefined) {
      lines[lines.length - 1] += next;
      i++;
    }
  }
  const clean = (l: string) => l.replace(/§/g, "&");
  return [clean(lines[0]), clean(lines[1] ?? "")];
}

/**
 * Insert a formatting code into a MOTD line. `start`/`end` are the remembered selection; with no remembered cursor
 * (the user never clicked into the line) the code goes at the beginning of the line, never blindly at the end.
 */
export function insertCode(value: string, code: string, start: number | null, end: number | null = start): { value: string; caret: number } {
  const a = start === null ? 0 : Math.min(Math.max(0, start), value.length);
  const b = end === null ? a : Math.min(Math.max(a, end), value.length);
  return { value: value.slice(0, a) + code + value.slice(b), caret: a + code.length };
}

/* ───────────── limits, validation, Bedrock, templates, undo ───────────── */

/** Visible characters one MOTD line may hold. The same number is enforced by the server action and shown by the counter. */
export const MOTD_LINE_MAX = 59;
/** Both lines together (the multiplayer list shows two lines); it follows from the per-line limit and is only shown as a summary. */
export const MOTD_TOTAL_MAX = MOTD_LINE_MAX * 2;
/** From this many characters the counter turns amber ("close to the limit"). */
export const MOTD_LINE_WARN = 52;
/** A Bedrock server-name is one line; kept to the same length as a Java line. */
export const BEDROCK_NAME_MAX = MOTD_LINE_MAX;

/** Characters a player sees: formatting codes removed, counted by code point (an emoji or a letter outside the BMP is one). */
export function motdVisibleLength(line: string): number {
  return Array.from(stripMotd(line)).length;
}

export type MotdProblem = { kind: "line"; line: 1 | 2; over: number } | { kind: "name"; over: number };

/** Checks each line against its limit; empty array means valid. Used by the studio and by the save action. */
export function validateMotd(line1: string, line2: string, edition: "JAVA" | "BEDROCK" = "JAVA"): MotdProblem[] {
  const a = motdVisibleLength(line1);
  const b = motdVisibleLength(line2);
  if (edition === "BEDROCK") return a > BEDROCK_NAME_MAX ? [{ kind: "name", over: a - BEDROCK_NAME_MAX }] : [];
  const out: MotdProblem[] = [];
  if (a > MOTD_LINE_MAX) out.push({ kind: "line", line: 1, over: a - MOTD_LINE_MAX });
  if (b > MOTD_LINE_MAX) out.push({ kind: "line", line: 2, over: b - MOTD_LINE_MAX });
  return out;
}

/** One English sentence for the first problem (server action result). */
export function motdProblemMessage(p: MotdProblem): string {
  if (p.kind === "line") return `MOTD line ${p.line} is ${p.over} character${p.over === 1 ? "" : "s"} over the ${MOTD_LINE_MAX} visible character limit`;
  return `The server name is ${p.over} character${p.over === 1 ? "" : "s"} over the ${BEDROCK_NAME_MAX} character limit`;
}

/** Bedrock keeps its title in `server-name` (one line, no motd key, no semicolon): plain visible text of the first line. */
export function toBedrockServerName(line1: string): string {
  return Array.from(stripMotd(line1).replace(/[;\r\n]/g, " ").replace(/\s+/g, " ").trim()).slice(0, BEDROCK_NAME_MAX).join("").trim();
}

/** The editable first line for a Bedrock server (the second line does not exist there). */
export function fromBedrockServerName(value: string): [string, string] {
  return [value.replace(/[&§]/g, ""), ""];
}

/** Pads a line with leading spaces so its visible text sits in the middle of the list entry (vanilla draws MOTDs left-aligned). */
export function centerLine(line: string, width = MOTD_LINE_MAX): string {
  const bare = line.replace(/^ +/, "");
  const pad = Math.max(0, Math.floor((width - motdVisibleLength(bare)) / 2));
  return " ".repeat(pad) + bare;
}

export type MotdTemplate = { id: string; lines: [string, string] };

/** Ready-made MOTDs on the 16 classic colours. `{name}` is replaced by the server name. Names live in the dictionary as panel.tools.motd.tpl.<id>. */
export const MOTD_TEMPLATES: MotdTemplate[] = [
  { id: "survival", lines: ["&a&l{name} &8| &7Survival", "&7Friendly community &8• &eJoin now"] },
  { id: "pvp", lines: ["&c&l{name} &8| &4PvP Arena", "&7Kits &8• &6Ranked &8• &eEvents"] },
  { id: "lobby", lines: ["&b&l{name}", "&dMinigames &8• &aParkour &8• &eBedWars"] },
  { id: "creative", lines: ["&d&l{name} &8| &fCreative", "&7Plots &8• &bBuild contests"] },
  { id: "event", lines: ["&6&l★ {name} ★", "&eSpecial event is live &8• &fJoin!"] },
  { id: "maintenance", lines: ["&c&l{name} &8| &7Maintenance", "&eBack soon &8• &7Thanks for waiting"] },
];

/** Fills a template for a server name, clipping the name so both lines stay inside the limit. */
export function fillTemplate(t: MotdTemplate, serverName: string): [string, string] {
  const fill = (l: string) => {
    const base = motdVisibleLength(l.replace("{name}", ""));
    const room = Math.max(1, MOTD_LINE_MAX - base);
    return l.replace("{name}", Array.from(serverName.replace(/[&§\r\n]/g, "")).slice(0, room).join(""));
  };
  return [fill(t.lines[0]), fill(t.lines[1])];
}

export type MotdLines = [string, string];
export type MotdHistory = { past: MotdLines[]; present: MotdLines; future: MotdLines[]; typing: boolean };

const HISTORY_MAX = 100;
const same = (a: MotdLines, b: MotdLines) => a[0] === b[0] && a[1] === b[1];

export function historyInit(present: MotdLines): MotdHistory {
  return { past: [], present, future: [], typing: false };
}

/** New state after an edit. Consecutive keystrokes (`typing`) collapse into one undo step; any other edit starts a new step. */
export function historyPush(h: MotdHistory, next: MotdLines, typing = false): MotdHistory {
  if (same(h.present, next)) return h;
  if (typing && h.typing) return { ...h, present: next, future: [] };
  return { past: [...h.past, h.present].slice(-HISTORY_MAX), present: next, future: [], typing };
}

/** Ends the current typing run so the next keystroke is a separate undo step (call on blur). */
export function historySeal(h: MotdHistory): MotdHistory {
  return h.typing ? { ...h, typing: false } : h;
}

export function historyUndo(h: MotdHistory): MotdHistory {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], typing: false };
}

export function historyRedo(h: MotdHistory): MotdHistory {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), typing: false };
}

export type PreviewEdition = "java" | "bedrock";

/**
 * What a list entry shows for the two lines. Java: both lines, every format. Bedrock clients joining through a bridge show the
 * first line as the title and the second as a sub line, with colours but without the obfuscated effect.
 */
export function motdPreviewModel(lines: MotdLines, edition: PreviewEdition): { segments: MotdSegment[]; line: number }[] {
  return lines.map((l, i) => ({
    line: i,
    segments: parseMotd(l).map((s) => (edition === "bedrock" ? { ...s, obfuscated: false } : s)),
  }));
}
