import Link from "next/link";
import type { ReactNode } from "react";
import { auth } from "@/auth";
import { getSettings } from "@/lib/settings";
import { getLocale, t } from "@/lib/i18n";
import { promoBarState } from "@/lib/promo-bar";
import { Brand } from "@/components/brand";
import { BrandMark } from "@/components/brand-mark";
import { LangSwitch } from "@/components/storefront/lang-switch";
import { PromoBar } from "@/components/storefront/promo-bar";

export default async function StoreLayout({ children }: { children: ReactNode }) {
  const [s, session, lang] = await Promise.all([getSettings(), auth(), getLocale()]);
  const promo = await promoBarState(s, lang);
  return (
    <div className="flex min-h-screen flex-col" dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} data-lang={lang}>
      {promo && <PromoBar {...promo} lang={lang} />}
      <header className="sticky top-0 z-40 border-b border-white/5 bg-zinc-950/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Brand name={s.brandName} logoUrl={s.logoUrl} />
          <nav className="hidden items-center gap-5 text-sm text-zinc-300 lg:flex">
            <Link href="/#network" className="hover:text-white">{t(lang, "nav.network")}</Link>
            <Link href="/plans" className="hover:text-white">{t(lang, "nav.plans")}</Link>
            <Link href="/configure" className="hover:text-white">{t(lang, "nav.custom")}</Link>
            <Link href="/order" className="hover:text-white">{t(lang, "nav.order")}</Link>
            <Link href="/servers" className="hover:text-white">{t(lang, "nav.servers")}</Link>
            <Link href="/status" className="hover:text-white">{t(lang, "nav.status")}</Link>
            {s.discordInviteUrl && (
              <a href={s.discordInviteUrl} target="_blank" rel="noreferrer" className="hover:text-white">{t(lang, "nav.discord")}</a>
            )}
          </nav>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <LangSwitch lang={lang} />
            {session?.user ? (
              <>
                {session.user.role !== "USER" && (
                  <Link href="/admin" className="btn-ghost btn-sm hidden sm:inline-flex">{t(lang, "nav.admin")}</Link>
                )}
                <Link href="/dashboard" className="btn-primary btn-sm whitespace-nowrap">{t(lang, "nav.dashboard")}</Link>
              </>
            ) : (
              <>
                <Link href="/login" className="btn-ghost btn-sm whitespace-nowrap">{t(lang, "nav.signin")}</Link>
                <Link href="/register" className="btn-primary btn-sm hidden sm:inline-flex">{t(lang, "nav.start")}</Link>
              </>
            )}
          </div>
        </div>
        <nav className="flex items-center gap-4 overflow-x-auto border-t border-white/5 px-4 py-2 text-sm text-zinc-300 scrollbar-thin lg:hidden" aria-label="Storefront">
          <Link href="/#network" className="shrink-0 hover:text-white">{t(lang, "nav.network")}</Link>
          <Link href="/plans" className="shrink-0 hover:text-white">{t(lang, "nav.plans")}</Link>
          <Link href="/configure" className="shrink-0 hover:text-white">{t(lang, "nav.custom")}</Link>
          <Link href="/order" className="shrink-0 hover:text-white">{t(lang, "nav.order")}</Link>
          <Link href="/servers" className="shrink-0 hover:text-white">{t(lang, "nav.servers")}</Link>
          <Link href="/status" className="shrink-0 hover:text-white">{t(lang, "nav.status")}</Link>
        </nav>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-white/5 px-4 py-8 text-center text-sm text-zinc-500">
        {!s.logoUrl && <BrandMark className="mx-auto mb-3 h-12 opacity-90" />}
        <div>
          © {new Date().getFullYear()} {s.brandName} · {t(lang, "footer.text", { currency: s.currency })} ·{" "}
          <Link href="/status" className="hover:text-zinc-300">{t(lang, "nav.status")}</Link>
        </div>
        <nav className="mt-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-1" aria-label="Policies">
          <Link href="/terms" className="hover:text-zinc-300">Terms</Link>
          <Link href="/privacy" className="hover:text-zinc-300">Privacy</Link>
          <Link href="/refunds" className="hover:text-zinc-300">Refunds</Link>
        </nav>
      </footer>
    </div>
  );
}
