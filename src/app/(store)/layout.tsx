import Link from "next/link";
import type { ReactNode } from "react";
import { auth } from "@/auth";
import { getSettings } from "@/lib/settings";
import { getLocale, t } from "@/lib/i18n";
import { promoBarState } from "@/lib/promo-bar";
import { Brand } from "@/components/brand";
import { BrandMark } from "@/components/brand-mark";
import { LangSwitch } from "@/components/storefront/lang-switch";
import { STORE_NAV } from "@/lib/store-routes";
import { SkipLink } from "@/components/skip-link";
import { MobileMenu } from "@/components/storefront/mobile-menu";
import { PromoBar } from "@/components/storefront/promo-bar";

export default async function StoreLayout({ children }: { children: ReactNode }) {
  const [s, session, lang] = await Promise.all([getSettings(), auth(), getLocale()]);
  const promo = await promoBarState(s, lang);
  return (
    <div className="flex min-h-screen flex-col" dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} data-lang={lang} data-storefront>
      <SkipLink label={t(lang, "nav.skip")} />
      {promo && <PromoBar {...promo} lang={lang} />}
      <header className="glass-sand-bar lg-bar lg-bar--canvas sticky top-0 z-40">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 max-[380px]:gap-2 max-[380px]:px-3 sm:px-6 sm:py-3">
          <div className="flex min-w-0 items-center gap-1">
            <MobileMenu lang={lang} discordUrl={s.discordInviteUrl || null} signedIn={!!session?.user} />
            <Brand name={s.brandName} logoUrl={s.logoUrl} />
          </div>
          <nav className="hidden items-center gap-1 text-sm lg:flex">
            {STORE_NAV.map((n) => <Link key={n.href} href={n.href} className="tab-pill">{t(lang, n.key)}</Link>)}
            <Link href="/demo" className="tab-pill text-text-secondary" data-testid="nav-demo">{t(lang, "demo.try")}</Link>
            {s.discordInviteUrl && (
              <a href={s.discordInviteUrl} target="_blank" rel="noreferrer" className="tab-pill">{t(lang, "nav.discord")}</a>
            )}
          </nav>
          <div className="flex items-center gap-1.5 sm:gap-2 max-[380px]:gap-1">
            <LangSwitch lang={lang} />
            {session?.user ? (
              <>
                {session.user.role !== "USER" && (
                  <Link href="/admin" className="btn-sand-ghost btn-sm hidden sm:inline-flex">{t(lang, "nav.admin")}</Link>
                )}
                <Link href="/dashboard" className="btn-sand btn-sm whitespace-nowrap max-[400px]:px-2!">{t(lang, "nav.dashboard")}</Link>
              </>
            ) : (
              <>
                <Link href="/login" className="btn-sand-ghost btn-sm whitespace-nowrap max-[380px]:px-2!">{t(lang, "nav.signin")}</Link>
                <Link href="/register" className="btn-sand btn-sm hidden sm:inline-flex">{t(lang, "nav.start")}</Link>
              </>
            )}
          </div>
        </div>
        <div className="hidden border-t border-border-subtle sm:block lg:hidden">
          <nav className="snap-tabs px-3 py-1.5 text-sm" aria-label={t(lang, "nav.aria.storefront")}>
            {STORE_NAV.map((n) => <Link key={n.href} href={n.href} className="tab-pill">{t(lang, n.key)}</Link>)}
            <Link href="/demo" className="tab-pill text-text-secondary" data-testid="nav-demo">{t(lang, "demo.try")}</Link>
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="page-in flex-1 scroll-mt-20 focus:outline-none!">{children}</main>
      <footer className="border-t border-border-subtle bg-bg-surface">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 text-sm sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
          <div className="min-w-0">
            {!s.logoUrl && <BrandMark className="mb-3 h-10 opacity-90" />}
            <div className="font-semibold text-text-primary">{s.brandName}</div>
            <p className="mt-1 max-w-xs text-text-secondary">{t(lang, "footer.text", { currency: s.currency })}</p>
          </div>
          <nav aria-label={t(lang, "nav.aria.product")} className="flex flex-col gap-2 text-text-secondary">
            <span className="eyebrow mb-1">{t(lang, "nav.plansBuilder")}</span>
            <Link href="/plans" className="hover:text-accent-hover coarse:inline-flex coarse:min-h-11 coarse:items-center">{t(lang, "mode.plans")}</Link>
            <Link href="/configure" className="hover:text-accent-hover coarse:inline-flex coarse:min-h-11 coarse:items-center">{t(lang, "mode.custom")}</Link>
            <Link href="/servers" className="hover:text-accent-hover coarse:inline-flex coarse:min-h-11 coarse:items-center">{t(lang, "nav.servers")}</Link>
            <Link href="/status" className="hover:text-accent-hover coarse:inline-flex coarse:min-h-11 coarse:items-center">{t(lang, "nav.status")}</Link>
            <Link href="/demo" className="hover:text-accent-hover coarse:inline-flex coarse:min-h-11 coarse:items-center">{t(lang, "demo.try")}</Link>
          </nav>
          <nav aria-label={t(lang, "nav.aria.policies")} className="flex flex-col gap-2 text-text-secondary">
            <span className="eyebrow mb-1">{t(lang, "footer.legal")}</span>
            <Link href="/terms" className="hover:text-accent-hover coarse:inline-flex coarse:min-h-11 coarse:items-center">{t(lang, "footer.terms")}</Link>
            <Link href="/privacy" className="hover:text-accent-hover coarse:inline-flex coarse:min-h-11 coarse:items-center">{t(lang, "footer.privacy")}</Link>
            <Link href="/refunds" className="hover:text-accent-hover coarse:inline-flex coarse:min-h-11 coarse:items-center">{t(lang, "footer.refunds")}</Link>
          </nav>
        </div>
        <div className="border-t border-border-subtle px-4 py-4 text-center text-xs text-text-secondary">© {new Date().getFullYear()} {s.brandName}</div>
      </footer>
    </div>
  );
}
