import { DICT, translate, type Lang } from "./i18n-dict";
import { pluralKey } from "./plural";

/** Messages with a number or name inside: [pattern, dictionary key, variable names in capture order]. */
const PATTERNS: [RegExp, string, string[]][] = [
  [/^Deleted (\d+) item\(s\)$/, "msg.deletedN", ["n"]],
  [/^Renewed for (\d+) days$/, "msg.renewedDays", ["n"]],
  [/^Restored “(.+)”$/, "msg.restored", ["name"]],
  [/^Java (\d+) selected, restart the server to switch$/, "msg.tools.javaSelected", ["v"]],
  [/^Java \(automatic\) selected, restart the server to switch$/, "msg.tools.javaAutoSelected", []],
  [/^Inventory updated, (.+) was kicked so the change sticks$/, "msg.tools.invKicked", ["name"]],
  [/^Restarting in (\d+) seconds, players are being warned in game$/, "msg.tools.restartIn", ["n"]],
  [/^Imported (.+) and extracted it$/, "msg.tools.importedExtracted", ["name"]],
  [/^Imported (.+)$/, "msg.tools.imported", ["name"]],
  [/^Template “(.+)” saved \(hidden until you activate it in Preset builder\)$/, "msg.tools.tpl.saved", ["title"]],
  [/^All files deleted\. A backup \(“(.+)”\) was saved first\.$/, "msg.tools.dz.wiped", ["name"]],
  [/^Use (\d+)–(\d+) characters\.$/, "err.sub.len", ["min", "max"]],
  [/^Upgraded, (.+) charged\. Restart to apply\.$/, "msg.tools.up.charged", ["amount"]],
  [/^Changed, (.+) credited back\. Restart to apply\.$/, "msg.tools.up.credited", ["amount"]],
  [/^Choose between (\d+) and (\d+) GB RAM\.$/, "err.tools.up.range", ["min", "max"]],
  [/^Only (\d+) GB more RAM is free on this host right now\.$/, "err.tools.up.freeRam", ["n"]],
  [/^This change costs (.+), above the (.+) limit\.$/, "err.tools.up.limit", ["amount", "max"]],
  [/^Your wallet needs (.+) for this change, top up first\.$/, "err.tools.up.wallet", ["amount"]],
  [/^MOTD line (\d) is (\d+) characters? over the (\d+) visible character limit$/, "err.tools.motdLine", ["n", "over", "max"]],
  [/^The server name is (\d+) characters? over the (\d+) character limit$/, "err.tools.motdName", ["over", "max"]],
  [/^Upload failed \(HTTP (\d+)\)$/, "msg.tools.upHttp", ["n"]],
  [/^Upload at most (\d+) files at once$/, "msg.tools.upMax", ["n"]],
  [/^This upload exceeds the (\d+) MB limit$/, "msg.tools.upLimit", ["n"]],
  [/^(\S+) kicked$/, "msg.tools.pl.kicked", ["name"]],
  [/^(\S+) banned$/, "msg.tools.pl.banned", ["name"]],
  [/^(\S+) unbanned$/, "msg.tools.pl.unbanned", ["name"]],
  [/^(\S+) is now an operator$/, "msg.tools.pl.op", ["name"]],
  [/^(\S+) is no longer an operator$/, "msg.tools.pl.deop", ["name"]],
  [/^(\S+) added to the whitelist$/, "msg.tools.pl.wlAdd", ["name"]],
  [/^(\S+) removed from the whitelist$/, "msg.tools.pl.wlRemove", ["name"]],
];

const RENAME_LIMIT_RE = /^You can change the domain (\d+) times per 24 hours\. Try again in (.+)\.$/;

/** "3 hours", "1 hour", "12 minutes", "1 minute" (from describeRetry in subdomain-rules.ts). */
function localizeWait(lang: Lang, wait: string): string {
  const m = /^(\d+) (hours?|minutes?)$/.exec(wait);
  if (!m) return wait;
  const n = Number(m[1]);
  return translate(lang, pluralKey(lang, `panel.tools.wait.${m[2].startsWith("hour") ? "hours" : "minutes"}`, n), { n });
}

/** Offline player actions append this to the message; it is localized separately. */
const SAVED_SUFFIX = " (saved, applies when the server starts)";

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
  if (text.endsWith(SAVED_SUFFIX)) return localizeMessage(lang, text.slice(0, -SAVED_SUFFIX.length)) + translate(lang, "msg.tools.pl.savedSuffix");
  const rename = RENAME_LIMIT_RE.exec(text);
  if (rename) return translate(lang, "err.tools.sub.limit", { n: rename[1], wait: localizeWait(lang, rename[2]) });
  const key = table().get(text);
  if (key) return DICT[key].ar;
  for (const [re, k, names] of PATTERNS) {
    const m = re.exec(text);
    if (m) return translate(lang, k, Object.fromEntries(names.map((n, i) => [n, m[i + 1]])));
  }
  return text;
}
