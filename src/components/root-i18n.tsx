"use client";

import { useLayoutEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { I18nProvider } from "@/components/i18n-provider";
import { applyHtmlLangDir, resolveHtmlLangDir } from "@/lib/html-lang";
import type { Lang } from "@/lib/i18n-dict";

/**
 * Root language provider. The root layout does not re-render on soft navigation (/admin <-> /dashboard share it), so the
 * language is derived from usePathname() here (correct during SSR, so the first client render matches the server HTML)
 * and mirrored onto <html> whenever the route changes. Admin is always English; every other route follows the cookie.
 */
export function RootI18n({ cookieLang, children }: { cookieLang: Lang; children: ReactNode }) {
  const { lang, dir } = resolveHtmlLangDir(usePathname(), cookieLang);
  useLayoutEffect(() => {
    applyHtmlLangDir(document.documentElement, lang, dir);
  }, [lang, dir]);
  return <I18nProvider lang={lang}>{children}</I18nProvider>;
}
