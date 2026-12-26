/**
 * Renders console-diagnosis findings in the customer's language (pure, client-safe). English always uses the
 * diagnoser's own wording, so the real panel stays byte-identical; other languages read the `dx.*` dictionary entries
 * the finding names and fall back to English when an entry is missing.
 */
import { DICT, translate, type Lang } from "./i18n-dict";
import type { Diagnosis, DiagnosisFix, DiagnosisSeverity, DiagnosisStep } from "./log-diagnosis";

type Vars = Record<string, string | number>;
export type DxPart = { text: string; value: boolean };

/** Text split into plain pieces and interpolated values, so a card can put the values in <bdi dir="ltr"> without innerHTML. */
export function dxParts(lang: Lang, key: string | undefined, fallback: string, vars: Vars = {}): DxPart[] {
  if (lang === "en" || !key || !DICT[key]) return [{ text: fallback, value: false }];
  const template = DICT[key][lang] ?? fallback;
  const out: DxPart[] = [];
  template.split(/\{(\w+)\}/).forEach((piece, i) => {
    // odd positions are placeholder names
    if (i % 2 === 0) {
      if (piece) out.push({ text: piece, value: false });
    } else out.push({ text: piece in vars ? String(vars[piece]) : `{${piece}}`, value: true });
  });
  return out;
}

/** Same as dxParts, as one plain string (aria labels, titles). */
export function dxText(lang: Lang, key: string | undefined, fallback: string, vars: Vars = {}): string {
  return lang === "en" || !key || !DICT[key] ? fallback : translate(lang, key, vars);
}

export const dxTitle = (lang: Lang, d: Diagnosis): DxPart[] => dxParts(lang, d.tk, d.title, d.vars);
export const dxDetail = (lang: Lang, d: Diagnosis): DxPart[] => dxParts(lang, d.dk, d.detail, d.vars);
export const dxStepKey = (d: Diagnosis, s: DiagnosisStep): string => `dx.${d.id}.s.${s.id}`;
export const dxStep = (lang: Lang, d: Diagnosis, s: DiagnosisStep): string => dxText(lang, dxStepKey(d, s), s.text);

/** The dictionary key of a fix button's label. */
export function dxFixKey(fix: DiagnosisFix): string {
  if (fix.action === "setJava") return fix.value ? "dx.fix.setJava" : "dx.fix.java";
  if (fix.action === "acceptEula") return "dx.fix.eula";
  if (fix.action === "openBilling") return "dx.fix.billing";
  if (fix.action === "openPlugins") return "dx.fix.plugins";
  if (fix.action === "openFiles") return "dx.fix.files";
  if (fix.action === "openProperties") return "dx.fix.properties";
  return fix.tool === "backups" ? "dx.fix.backups" : "dx.fix.profiler";
}
export const dxFixLabel = (lang: Lang, fix: DiagnosisFix): string => dxText(lang, dxFixKey(fix), fix.label, { value: fix.value ?? "" });

/** Card chrome (title, counts, button labels). English is returned as written in the dictionary. */
export const dxUi = (lang: Lang, key: string, vars: Vars = {}): string => translate(lang, `dx.ui.${key}`, vars);
export const dxSeverity = (lang: Lang, s: DiagnosisSeverity): string => dxUi(lang, `sev.${s}`);
