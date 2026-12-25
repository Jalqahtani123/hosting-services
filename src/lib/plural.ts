import type { Lang } from "./i18n-dict";

export type PluralCategory = "one" | "two" | "few" | "many";

/** English: one / many. Arabic: 1 one, 2 two, 3-10 few, everything else many (11-99 and 0 take the singular with tanwin). */
export function pluralCategory(lang: Lang, n: number): PluralCategory {
  if (lang === "en") return n === 1 ? "one" : "many";
  const k = Math.abs(Math.trunc(n));
  if (k === 1) return "one";
  if (k === 2) return "two";
  const r = k % 100;
  if (r >= 3 && r <= 10) return "few";
  return "many";
}

/** Dictionary key of a plural family: `${base}.one|two|few|many`. */
export function pluralKey(lang: Lang, base: string, n: number): string {
  return `${base}.${pluralCategory(lang, n)}`;
}
