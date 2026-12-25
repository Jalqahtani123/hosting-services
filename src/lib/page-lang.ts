import type { Lang } from "./i18n-dict";

type LangNode = { getAttribute(name: string): string | null; closest?(selector: string): LangNode | null };
type LangDoc = { activeElement: LangNode | null; querySelector(selector: string): LangNode | null; documentElement: LangNode };

/** A pinned language wins; otherwise follow the screen the dialog or toast belongs to. */
export function resolveUiLang(forced?: Lang, doc?: LangDoc): Lang {
  return forced ?? pageLang(doc);
}

/**
 * Language of the screen a dialog or toast belongs to: the closest [data-lang] wrapper around the focused element
 * (so a tool inside an English-only island is English even on an Arabic page), then the first [data-lang] wrapper
 * on the page, then <html>.
 */
export function pageLang(doc: LangDoc = document as unknown as LangDoc): Lang {
  const el = doc.activeElement?.closest?.("[data-lang]") ?? doc.querySelector("[data-lang]") ?? doc.documentElement;
  return (el.getAttribute("data-lang") ?? el.getAttribute("lang")) === "ar" ? "ar" : "en";
}
