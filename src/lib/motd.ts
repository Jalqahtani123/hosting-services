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

/** "&aLine 1" + "&eLine 2" → value for server.properties (escaped § and \n). */
export function toPropertiesMotd(line1: string, line2: string): string {
  const esc = (s: string) => s.replace(/&([0-9a-fk-or])/gi, "\\u00A7$1").replace(/§/g, "\\u00A7");
  return line2.trim() ? `${esc(line1)}\\n${esc(line2)}` : esc(line1);
}

/** server.properties motd value → two editable lines using & codes. */
export function fromPropertiesMotd(value: string): [string, string] {
  const decoded = value.replace(/\\u00a7/gi, "&").replace(/§/g, "&");
  const [a, b = ""] = decoded.split(/\\n|\n/);
  return [a, b];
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
