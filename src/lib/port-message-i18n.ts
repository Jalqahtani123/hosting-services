/**
 * Client-side translation of the English messages produced by checkPortChoice (src/lib/port-choice.ts) and the
 * checkPort server action. port-choice.ts keeps its English strings and return shapes; this file maps each known
 * message pattern to a dictionary key. tests/arabic-checkout.test.ts pins every English message so a wording change
 * there fails the test instead of silently falling back to English.
 */
import { translate, type Lang } from "./i18n-dict";

const PATTERNS: { re: RegExp; key: string; vars: (m: RegExpMatchArray) => Record<string, string> }[] = [
  { re: /^Out of range, use (\d+-\d+) \((TCP|UDP)\)$/, key: "port.range", vars: (m) => ({ range: m[1], proto: m[2] }) },
  { re: /^Enter a whole port number \((\d+-\d+)\)$/, key: "port.whole", vars: (m) => ({ range: m[1] }) },
  { re: /^In use, pick another port$/, key: "port.inUse", vars: () => ({}) },
  { re: /^Available$/, key: "cfg.available", vars: () => ({}) },
  { re: /^Could not check the port, try again$/, key: "cfg.portCheckFail", vars: () => ({}) },
  { re: /^Choose Java \(TCP\) or Bedrock \(UDP\) first$/, key: "port.chooseEdition", vars: () => ({}) },
];

/** English passes through untouched; Arabic maps known messages by pattern (numbers kept) and leaves unknown text as is. */
export function localizePortMessage(msg: string, lang: Lang): string {
  if (lang === "en") return msg;
  for (const p of PATTERNS) {
    const m = msg.match(p.re);
    if (m) return translate(lang, p.key, p.vars(m));
  }
  return msg;
}
