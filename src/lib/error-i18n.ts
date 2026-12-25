import { DICT, translate, type Lang } from "./i18n-dict";

/** Messages with a number or name inside: [pattern, dictionary key, variable names in capture order]. */
const PATTERNS: [RegExp, string, string[]][] = [
  [/^Deleted (\d+) item\(s\)$/, "msg.deletedN", ["n"]],
  [/^Renewed for (\d+) days$/, "msg.renewedDays", ["n"]],
  [/^Restored “(.+)”$/, "msg.restored", ["name"]],
];

let reverse: Map<string, string> | null = null;

/** English text -> dictionary key for every server-originated message (`err.*` errors, `msg.*` success messages). */
function table(): Map<string, string> {
  if (!reverse) {
    reverse = new Map();
    for (const [key, entry] of Object.entries(DICT)) if (key.startsWith("err.") || key.startsWith("msg.")) reverse.set(entry.en, key);
  }
  return reverse;
}

/**
 * Server actions return English sentences (already scrubbed by customerErrorMessage). In Arabic the known ones are
 * shown translated; anything else is passed through untouched rather than guessed at.
 */
export function localizeMessage(lang: Lang, text: string): string {
  if (lang !== "ar") return text;
  const key = table().get(text);
  if (key) return DICT[key].ar;
  for (const [re, k, names] of PATTERNS) {
    const m = re.exec(text);
    if (m) return translate(lang, k, Object.fromEntries(names.map((n, i) => [n, m[i + 1]])));
  }
  return text;
}
