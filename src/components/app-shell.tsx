import Link from "next/link";
import type { ReactNode } from "react";
import { SignOutButton } from "./sign-out-button";
import { Brand } from "./brand";
import { NavLinks, type NavItem } from "./nav-links";
import { GlobalChrome, PaletteButton } from "./global-chrome";
import { Breadcrumbs } from "./breadcrumbs";
import { FadeScroller } from "./ui/fade-scroller";
import { SkipLink } from "./skip-link";
import { AppScopeProvider } from "./ui/app-scope";
import { translate, type Lang } from "@/lib/i18n-dict";

export function AppShell({
  brand,
  logoUrl,
  nav,
  user,
  topRight,
  children,
  badge,
  lang = "en",
}: {
  brand: string;
  logoUrl: string | null;
  nav: NavItem[];
  user: { name: string | null; email: string; image: string | null; role: string };
  topRight?: ReactNode;
  children: ReactNode;
  badge?: string;
  /** Page language; English-only areas (admin) keep the default. */
  lang?: Lang;
}) {
  const tr = (key: string) => translate(lang, key);
  return (
    <AppScopeProvider>
    <div className="flex min-h-screen" data-app="" dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} data-lang={lang}>
      <SkipLink label={tr("nav.skip")} />
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col glass-surface rounded-none border-y-0 border-s-0 p-3 lg:flex">
        <div className="mb-5 flex items-center justify-between px-2 pt-1">
          <Brand name={brand} logoUrl={logoUrl} />
        </div>
        {badge && <span className="eyebrow mb-3 ms-2 w-fit rounded-md border border-border-subtle px-2 py-0.5">{badge}</span>}
        <NavLinks items={nav} />
        <div className="mt-auto border-t border-text-primary/[0.08] pt-3">
          <div className="flex items-center gap-3">
            {user.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.image} alt="" className="h-9 w-9 rounded-full" />
            ) : (
              <span className="flex h-9 w-9 items-center justify-center rounded-full border border-text-primary/10 bg-text-primary/[0.06] font-medium text-text-primary">
                {(user.name ?? user.email).charAt(0).toUpperCase()}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-text-primary">{user.name ?? tr("shell.account")}</div>
              <div className="truncate text-xs text-text-secondary">{user.email}</div>
            </div>
            <SignOutButton lang={lang} />
          </div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="lg-bar lg-bar--elevated sticky top-0 z-30 flex h-14 items-center justify-between gap-2 glass-elevated rounded-none border-x-0 border-t-0 shadow-none px-3 sm:px-4 lg:px-8">
          <div className="min-w-0 lg:hidden">
            <Brand name={brand} logoUrl={logoUrl} />
          </div>
          <div className="hidden min-w-0 items-center gap-4 text-sm text-text-muted lg:flex">
            <Link href="/" className="shrink-0 hover:text-text-secondary"><span className="rtl:hidden" aria-hidden>←</span><span className="hidden rtl:inline" aria-hidden>→</span> {tr("shell.storefront")}</Link>
            <Breadcrumbs />
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <PaletteButton />
            {topRight}
          </div>
        </header>
        <nav aria-label={tr("shell.sections")} className="border-b border-border-subtle lg:hidden">
          <FadeScroller className="snap-tabs scroll-px-3 px-3 py-1.5">
            <NavLinks items={nav} horizontal />
            <SignOutButton variant="tab" lang={lang} />
          </FadeScroller>
        </nav>
        <main id="main" tabIndex={-1} className="page-in flex-1 scroll-mt-14 focus:outline-none! px-3 py-4 sm:px-4 sm:py-6 lg:px-8">{children}</main>
      </div>
      <GlobalChrome canAdmin={user.role === "ADMIN" || user.role === "STAFF"} />
    </div>
    </AppScopeProvider>
  );
}
