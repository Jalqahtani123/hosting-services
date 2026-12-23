/**
 * Client-side translation of English messages that server code returns to the order wizard (subdomain / server-name
 * reasons, order errors, Java compatibility, builder cap badges). The server text stays English (tests pin it);
 * this maps known messages to dictionary keys at the render site. Unknown text passes through unchanged.
 * tests/arabic-checkout.test.ts checks every mapped literal still exists in its source file.
 */
import { translate, type Lang } from "./i18n-dict";

type Rule = { re: RegExp; key: string; vars?: (m: RegExpMatchArray) => Record<string, string> };

const exact = (text: string, key: string): Rule => ({ re: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), key });

/** The exact English literals this module translates, as [source file, text, key]. Exported for the pinning test. */
export const EXACT_MESSAGES: [string, string, string][] = [
  ["src/lib/subdomain-rules.ts", "Use only lowercase letters, numbers and dashes.", "err.sub.chars"],
  ["src/lib/subdomain-rules.ts", "A name can't start or end with a dash.", "err.sub.edge"],
  ["src/lib/subdomain-rules.ts", "Two dashes in a row aren't allowed at that position.", "err.sub.dash2"],
  ["src/lib/subdomain-rules.ts", "That subdomain is reserved.", "err.sub.reserved"],
  ["src/lib/servers.ts", "Already taken.", "err.sub.taken"],
  ["src/lib/server-slug.ts", "Use only letters, numbers and spaces in the server name.", "err.slug.chars"],
  ["src/lib/server-slug.ts", "The server name can't start or end with a separator.", "err.slug.edge"],
  ["src/lib/server-slug.ts", "The server name needs at least one letter or number.", "err.slug.alnum"],
  ["src/lib/server-slug.ts", "That server name is reserved, pick another.", "err.slug.reserved"],
  ["src/lib/server-slug-check.ts", "That name is already taken.", "err.slug.taken"],
  ["src/lib/server-slug-check.ts", "You have an archived server with this name, ask support to restore it, or pick another name.", "err.slug.archivedMine"],
  ["src/lib/server-slug-check.ts", "That name is reserved for a previous server, pick another.", "err.slug.archived"],
  ["src/actions/order.ts", "That server name was just taken, please pick another.", "err.slug.justTaken"],
  ["src/actions/order.ts", "Promo code not found", "err.promo.notFound"],
  ["src/actions/order.ts", "This promo code has expired", "err.promo.expired"],
  ["src/actions/order.ts", "This promo code has reached its usage limit", "err.promo.limit"],
  ["src/actions/order.ts", "You have already used this promo code", "err.promo.used"],
  ["src/actions/order.ts", "Invalid code", "err.promo.invalid"],
  ["src/actions/order.ts", "Invalid promo code", "err.promo.invalidOrder"],
  ["src/actions/order.ts", "Insufficient balance, add funds from the Wallet page.", "err.funds"],
  ["src/actions/order.ts", "That subdomain or port was just taken, please try again.", "err.portSub.taken"],
  ["src/actions/order.ts", "Server name must be at least 3 characters", "err.nameMin"],
  ["src/actions/order.ts", "That software isn't available right now", "err.software"],
  ["src/actions/order.ts", "Choose one of the available packages", "err.package"],
  ["src/actions/order.ts", "Extras are only available on custom builds", "err.extrasCustom"],
  ["src/actions/order.ts", "Extra ports aren't available yet. Every server includes one dedicated port.", "err.extraPorts"],
  ["src/actions/order.ts", "That preset is no longer available", "err.preset"],
  ["src/actions/order.ts", "That preset needs different software, pick the matching software card", "err.presetSoftware"],
  ["src/actions/order.ts", "No node has enough free capacity for this server.", "err.noNode"],
  ["src/actions/order.ts", "Server provisioning isn't connected yet, please try again later", "err.provisioning"],
  ["src/actions/order.ts", "Out of stock, no server slots are available right now. Join the waitlist and we'll email you.", "err.stockOut"],
  ["src/actions/order.ts", "New orders are paused for a few minutes while we free up storage on the host. Join the waitlist and we'll email you.", "err.diskPaused"],
  ["src/actions/order.ts", "New orders are paused briefly while the host frees up memory. Join the waitlist and we'll email you.", "err.ramPaused"],
  ["src/lib/capacity-math.ts", "Currently full. Join the waitlist and we'll email you.", "err.full"],
];

const RULES: Rule[] = [
  ...EXACT_MESSAGES.map(([, text, key]) => exact(text, key)),
  { re: /^Use (\d+)–(\d+) characters\.$/, key: "err.sub.len", vars: (m) => ({ min: m[1], max: m[2] }) },
  { re: /^Use (\d+)–(\d+) letters or numbers in the server name\.$/, key: "err.slug.len", vars: (m) => ({ min: m[1], max: m[2] }) },
  { re: /^Only (\d+) GB RAM is available right now\.$/, key: "err.ramOnly", vars: (m) => ({ n: m[1] }) },
  { re: /^Currently full \((\d+)\/(\d+) occupied\)\. Join the waitlist and we'll email you\.$/, key: "err.fullSpots", vars: (m) => ({ used: m[1], max: m[2] }) },
];

/** Translates a server-side reason / error for the wizard. English is returned unchanged. */
export function localizeCheckoutMessage(msg: string, lang: Lang): string {
  if (lang === "en") return msg;
  const sub = msg.match(/^Subdomain: (.+)$/);
  if (sub) return translate(lang, "err.subPrefix", { reason: localizeCheckoutMessage(sub[1], lang) });
  for (const r of RULES) {
    const m = msg.match(r.re);
    if (m) return translate(lang, r.key, r.vars ? r.vars(m) : {});
  }
  return msg;
}

/** Java compatibility text from src/lib/java.ts (only the warn / block messages are ever shown). */
export function localizeJavaMessage(msg: string, lang: Lang): string {
  if (lang === "en") return msg;
  let m = msg.match(/^(Velocity(?: 4\.x)?|BungeeCord) needs at least Java (\d+)\. Java (\d+) will not start this proxy\.$/);
  if (m) return translate(lang, "java.proxyNeeds", { name: m[1], min: m[2], java: m[3] });
  m = msg.match(/^Minecraft (\S+) needs at least Java (\d+)\. Java (\d+) will not start this server\.$/);
  if (m) return translate(lang, "java.mcNeeds", { v: m[1], need: m[2], java: m[3] });
  m = msg.match(/^Minecraft (\S+) is old and usually only starts on Java 8\. Newer Java may crash on startup\.$/);
  if (m) return translate(lang, "java.mcOld", { v: m[1] });
  return msg;
}

/** Singular / plural unit name of a builder row (units come from src/lib/builder-limits.ts). GB stays Latin. */
export function limitUnit(lang: Lang, qty: number, unit: string): string {
  if (unit === "GB") return unit;
  const key = `${qty === 1 ? "cfg.u1." : "cfg.u."}${unit}`;
  const out = translate(lang, key);
  return out === key ? unit : out;
}

export function limitLabel(lang: Lang, id: string, fallback: string): string {
  const key = `cfg.lim.l.${id}`;
  const out = translate(lang, key);
  return out === key ? fallback : out;
}

/** Builder cap badge ("Max reached: ...") from src/lib/builder-limits.ts. */
export function localizeCapReason(msg: string, lang: Lang): string {
  if (lang === "en") return msg;
  let m = msg.match(/^Max reached: Node capacity, (\d+) GB free right now$/);
  if (m) return translate(lang, "cfg.cap.node", { n: m[1] });
  m = msg.match(/^Max reached: admin limit (\d+) GB$/);
  if (m) return translate(lang, "cfg.cap.admin", { n: m[1] });
  m = msg.match(/^Max reached: plan maximum (\d+) GB$/);
  if (m) return translate(lang, "cfg.cap.plan", { n: m[1] });
  m = msg.match(/^Max reached: (\d+) (\S+) (admin limit|plan limit)$/);
  if (m) return translate(lang, m[3] === "admin limit" ? "cfg.cap.extraAdmin" : "cfg.cap.extraPlan", { n: m[1], unit: limitUnit(lang, Number(m[1]), m[2]) });
  return msg;
}
