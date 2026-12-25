"use client";

import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { translate, type Lang } from "@/lib/i18n-dict";
import { richOf } from "@/lib/rich";

type Vars = Record<string, string | number>;
type I18n = {
  lang: Lang;
  dir: "ltr" | "rtl";
  t: (key: string, vars?: Vars) => string;
  /** Like t(), but `**word**` becomes <b>word</b>. */
  rich: (key: string, vars?: Vars) => ReactNode;
};

const make = (lang: Lang): I18n => ({ lang, dir: lang === "ar" ? "rtl" : "ltr", t: (key, vars) => translate(lang, key, vars), rich: (key, vars) => richOf(translate(lang, key, vars)) });
const I18nContext = createContext<I18n>(make("en"));

/** Fed by the server layouts (which read the `lang` cookie). Client components call useT() instead of taking a `lang` prop. */
export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const t = useCallback((key: string, vars?: Vars) => translate(lang, key, vars), [lang]);
  const value = useMemo<I18n>(() => ({ lang, dir: lang === "ar" ? "rtl" : "ltr", t, rich: (key, vars) => richOf(t(key, vars)) }), [lang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** { t, lang, dir } for the current language; English outside a provider. */
export function useT(): I18n {
  return useContext(I18nContext);
}
