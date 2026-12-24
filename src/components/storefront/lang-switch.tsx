"use client";

import { setLocale } from "@/actions/locale";
import { Languages } from "lucide-react";
import type { Lang } from "@/lib/i18n-dict";

/** EN | عربي — stores the choice in a cookie through a server action (deterministic re-render, no client cookie race); the storefront re-renders in that language (RTL for Arabic). */
export function LangSwitch({ lang }: { lang: Lang }) {
  const next: Lang = lang === "ar" ? "en" : "ar";
  return (
    <button
      type="button"
      data-testid="lang-switch"
      className="btn-sand-ghost btn-sm"
      aria-label={next === "ar" ? "التبديل إلى العربية" : "Switch to English"}
      onClick={() => void setLocale(next)}
    >
      <Languages className="h-4 w-4" />
      <span className={lang === "en" ? "font-semibold text-accent-hover" : "text-text-secondary hover:text-text-primary"}>EN</span>
      <span className="text-border-strong" aria-hidden>|</span>
      <span className={lang === "ar" ? "font-semibold text-accent-hover" : "text-text-secondary hover:text-text-primary"}>عربي</span>
    </button>
  );
}
