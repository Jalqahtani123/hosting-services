/**
 * Render-time translation of the notes the version catalog returns (src/lib/version-catalog-core.ts: STATIC_NOTE and
 * cachedNote). The server text stays English (tests pin it); known messages map to dictionary keys, unknown text
 * passes through unchanged. tests/status-i18n.test.ts checks the source literals still exist.
 */
import { translate, type Lang } from "./i18n-dict";

/** Must equal STATIC_NOTE in version-catalog-core.ts (drift-tested). */
export const STATIC_NOTE_EN = "The live version list is unavailable, showing the built-in list. Newer releases may be missing.";

/** Arabic count forms: 1, 2, 3-10 (plural noun), 11+ (singular noun). Keys: ver.age.<unit>.{one,two,few} and ver.age.<unit> for 11+. */
function plural(lang: Lang, unit: "min" | "h" | "days", n: number): string {
  const form = n === 1 ? ".one" : n === 2 ? ".two" : n >= 3 && n <= 10 ? ".few" : "";
  return translate(lang, `ver.age.${unit}${form}`, { n });
}

function localizeAge(age: string, lang: Lang): string {
  if (age === "just now") return translate(lang, "ver.age.now");
  const m = age.match(/^(\d+) (min|h|days) ago$/);
  return m ? plural(lang, m[2] as "min" | "h" | "days", Number(m[1])) : age;
}

export function localizeCatalogNote(note: string, lang: Lang): string {
  if (lang === "en") return note;
  if (note === STATIC_NOTE_EN) return translate(lang, "ver.note.static");
  const m = note.match(/^Showing the list cached (.+): the upstream version list is unreachable right now\.$/);
  if (m) return translate(lang, "ver.note.cached", { age: localizeAge(m[1], lang) });
  return note;
}
