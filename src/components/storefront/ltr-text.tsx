import type { ReactNode } from "react";
import { localizeRegion, translate, type Lang } from "@/lib/i18n-dict";

/** Placeholders whose value is free text (an admin-entered region): isolated with dir="auto" so Arabic names keep their own order. */
const AUTO_DIR = new Set(["region", "unit"]);

/** Translates `key` and renders every {placeholder} value inside <bdi>: figures stay LTR (class num), free text follows its own direction. */
export function LtrText({ lang, k, vars }: { lang: Lang; k: string; vars: Record<string, string | number> }) {
  const parts = translate(lang, k).split(/\{(\w+)\}/);
  const out: ReactNode[] = parts.map((part, i) =>
    i % 2 === 0 ? part : AUTO_DIR.has(part) ? <bdi key={i} dir="auto">{part === "region" ? localizeRegion(lang, String(vars[part] ?? "")) : vars[part]}</bdi> : <bdi key={i} dir="ltr" className="num">{vars[part] ?? ""}</bdi>,
  );
  return <>{out}</>;
}
