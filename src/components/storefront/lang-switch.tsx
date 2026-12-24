"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Languages } from "lucide-react";
import type { Lang } from "@/lib/i18n-dict";

/** EN | عربي — stores the choice in a cookie; the storefront re-renders in that language (RTL for Arabic). */
export function LangSwitch({ lang }: { lang: Lang }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const next: Lang = lang === "ar" ? "en" : "ar";
  return (
    <button
      type="button"
      data-testid="lang-switch"
      aria-busy={pending}
      disabled={pending}
      className="btn-sand-ghost btn-sm"
      aria-label={next === "ar" ? "التبديل إلى العربية" : "Switch to English"}
      onClick={() => {
        document.cookie = `lang=${next}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
        // the cookie is already written, so the refreshed server render (layout dir/lang, nav labels, sections) reads the new language
        startTransition(() => router.refresh());
      }}
    >
      <Languages className="h-4 w-4" />
      <span className={lang === "en" ? "font-semibold text-accent-hover" : "text-text-secondary hover:text-text-primary"}>EN</span>
      <span className="text-border-strong" aria-hidden>|</span>
      <span className={lang === "ar" ? "font-semibold text-accent-hover" : "text-text-secondary hover:text-text-primary"}>عربي</span>
    </button>
  );
}
