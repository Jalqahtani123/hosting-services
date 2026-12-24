"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Languages } from "lucide-react";
import { setLocale } from "@/actions/locale";
import { waitForLang } from "@/lib/wait-for-lang";
import type { Lang } from "@/lib/i18n-dict";

const rendered = () => document.querySelector("[data-storefront]")?.getAttribute("data-lang");

/**
 * EN | عربي — the cookie is set by a server action. Because the client has been seen to drop the re-rendered payload,
 * the click then waits until the storefront wrapper really shows the new language, retries with router.refresh() once, and finally reloads.
 * Clicks never disable the button: while a switch is in flight the last intended language wins.
 */
export function LangSwitch({ lang }: { lang: Lang }) {
  const router = useRouter();
  const wanted = useRef<Lang | null>(null);
  const running = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const next: Lang = lang === "ar" ? "en" : "ar";

  const switchTo = async (target: Lang) => {
    const opts = { isCancelled: () => !alive.current };
    await setLocale(target);
    if (await waitForLang(target, rendered, opts)) return;
    if (!alive.current) return;
    router.refresh();
    if (await waitForLang(target, rendered, opts)) return;
    if (alive.current) window.location.reload();
  };

  const onClick = async () => {
    // a click during an in-flight switch toggles the intended language, not the stale rendered one
    wanted.current = (running.current ? wanted.current : lang) === "ar" ? "en" : "ar";
    if (running.current) return;
    running.current = true;
    try {
      let done: Lang | null = null;
      while (alive.current && wanted.current && wanted.current !== done) {
        done = wanted.current;
        await switchTo(done);
      }
    } finally {
      running.current = false;
      wanted.current = null;
    }
  };

  return (
    <button
      type="button"
      data-testid="lang-switch"
      className="btn-sand-ghost btn-sm"
      aria-label={next === "ar" ? "التبديل إلى العربية" : "Switch to English"}
      onClick={() => void onClick()}
    >
      <Languages className="h-4 w-4" />
      <span className={lang === "en" ? "font-semibold text-accent-hover" : "text-text-secondary hover:text-text-primary"}>EN</span>
      <span className="text-border-strong" aria-hidden>|</span>
      <span className={lang === "ar" ? "font-semibold text-accent-hover" : "text-text-secondary hover:text-text-primary"}>عربي</span>
    </button>
  );
}
