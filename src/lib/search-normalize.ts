/**
 * Shared text normalisation for every search box (demo palette, panel palette, global palette).
 * Pure: no clock, no storage, no DOM.
 */

/** Lower case, no combining marks, no Arabic tatweel, one alef form and one yeh form (heh / teh marbuta are left as typed), single spaces. */
export function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, "")
    .replace(/[\u0622\u0623\u0625]/g, "\u0627")
    .replace(/\u0649/g, "\u064a")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_INDIC_ZERO = 0x06f0;

/** Folds one character (no trimming, no collapsing). Alef and hamza forms, teh marbuta to heh, hamza-on-waw/yeh to the bare letter, Arabic-Indic digits to ASCII. */
function foldChar(ch: string): string {
  const base = /\s/.test(ch) ? " " : normalizeText(ch);
  return base
    .replace(/\u0629/g, "\u0647")
    .replace(/\u0624/g, "\u0648")
    .replace(/\u0626/g, "\u064a")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - ARABIC_INDIC_ZERO))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - EXTENDED_INDIC_ZERO));
}

/** Search form of a string: `normalizeText` plus teh marbuta, hamza carriers and Arabic-Indic digits, so ة/ه, أ/ا, ٣/3 all compare equal. */
export function normalizeSearch(s: string): string {
  return Array.from(s.normalize("NFC")).map(foldChar).join("").replace(/\s+/g, " ").trim();
}

/** Folded text plus, for each folded character, the index in the original string it came from (used to highlight the original text). */
function foldWithMap(text: string): { folded: string; map: number[] } {
  let folded = "";
  const map: number[] = [];
  let at = 0;
  for (const ch of Array.from(text)) {
    const out = foldChar(ch);
    folded += out;
    for (let u = 0; u < out.length; u++) map.push(at);
    at += ch.length;
  }
  return { folded, map };
}

export type HighlightPart = { text: string; match: boolean };

/**
 * Splits `text` into plain and matched parts for a query. A contiguous (normalised) hit highlights that run; otherwise an in-order
 * subsequence highlights its characters; with no hit the whole text is one plain part. Parts are plain strings: render them as React text nodes.
 */
export function splitHighlight(text: string, query: string): HighlightPart[] {
  const q = normalizeSearch(query);
  if (!text) return [];
  if (!q) return [{ text, match: false }];
  const { folded, map } = foldWithMap(text);
  const marks = new Array<boolean>(text.length).fill(false);
  const mark = (fromFolded: number, toFolded: number) => {
    for (let k = fromFolded; k < toFolded; k++) {
      const start = map[k];
      const nextStart = map[k + 1] ?? text.length;
      for (let p = start; p < Math.max(nextStart, start + 1); p++) marks[p] = true;
    }
  };
  const idx = folded.indexOf(q);
  if (idx >= 0) mark(idx, idx + q.length);
  else {
    let from = 0;
    for (const ch of Array.from(q)) {
      if (ch === " ") continue;
      const found = folded.indexOf(ch, from);
      if (found < 0) return [{ text, match: false }];
      mark(found, found + ch.length);
      from = found + ch.length;
    }
  }
  // Parts are built per code point so a surrogate pair is never split; a code point is marked when any of its units is.
  const parts: HighlightPart[] = [];
  let p = 0;
  for (const ch of Array.from(text)) {
    let on = false;
    for (let u = 0; u < ch.length; u++) on = on || marks[p + u];
    const last = parts[parts.length - 1];
    if (last && last.match === on) last.text += ch;
    else parts.push({ text: ch, match: on });
    p += ch.length;
  }
  return parts;
}
