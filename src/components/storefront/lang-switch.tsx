"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Languages } from "lucide-react";
import { waitForLang } from "@/lib/wait-for-lang";
import type { Lang } from "@/lib/i18n-dict";

const rendered = () => document.querySelector("[data-storefront], [data-lang]")?.getAttribute("data-lang");
const stored = (): Lang | null => (/(?:^|; )lang=(ar|en)(?:;|$)/.exec(document.cookie)?.[1] as Lang | undefined) ?? null;

/**
 * EN | عربي. The click writes the `lang` cookie synchronously, so the browser's cookie jar always holds the last click and
 * there is no request whose Set-Cookie can land late or out of order (the server-action version raced its own reload fallback:
 * the reload left with the old cookie while the next action's Set-Cookie was still in flight). The storefront is then
 * re-rendered with router.refresh(); if the wrapper still shows another language it retries once, and reloads as a last
 * resort. A click during a refresh only changes the cookie; the running loop converges on the newest value.
 */
export function LangSwitch({ lang, variant = "storefront" }: { lang: Lang; variant?: "storefront" | "app" }) {
  const router = useRouter();
  const running = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const next: Lang = lang === "ar" ? "en" : "ar";

  const converge = async () => {
    running.current = true;
    try {
      let tries = 0;
      let last: Lang | null = null;
      while (alive.current) {
        const want = stored() ?? "en";
        if (rendered() === want) return;
        if (want !== last) {
          last = want;
          tries = 0;
        }
        if (tries >= 2) {
          window.location.reload();
          return;
        }
        tries++;
        router.refresh();
        await waitForLang(want, rendered, { isCancelled: () => !alive.current });
      }
    } finally {
      running.current = false;
    }
  };

  const onClick = () => {
    // the intended language is the stored one (a click during a refresh toggles it, not the stale rendered one)
    const target: Lang = (stored() ?? lang) === "ar" ? "en" : "ar";
    document.cookie = `lang=${target}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    if (!running.current) void converge();
  };

  return (
    <button
      type="button"
      data-testid="lang-switch"
      className={variant === "app" ? "btn-ghost btn-sm max-sm:h-11 max-sm:px-2!" : "btn-sand-ghost btn-sm max-[380px]:px-2!"}
      aria-label={next === "ar" ? "التبديل إلى العربية" : "Switch to English"}
      onClick={onClick}
    >
      <Languages className={variant === "app" ? "h-4 w-4 max-sm:hidden" : "h-4 w-4 rtl:max-[400px]:hidden"} />
      <span className={lang === "en" ? "font-semibold text-accent-hover" : "text-text-secondary hover:text-text-primary"}>EN</span>
      <span className="text-border-strong" aria-hidden>|</span>
      <span className={lang === "ar" ? "font-semibold text-accent-hover" : "text-text-secondary hover:text-text-primary"}>عربي</span>
    </button>
  );
}
