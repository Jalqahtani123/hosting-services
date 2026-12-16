import Link from "next/link";
import type { ReactNode } from "react";
import { LogOut } from "lucide-react";
import { logout } from "@/actions/auth";
import { Brand } from "./brand";
import { NavLinks, type NavItem } from "./nav-links";
import { GlobalChrome, PaletteButton } from "./global-chrome";
import { Breadcrumbs } from "./breadcrumbs";
import { FadeScroller } from "./ui/fade-scroller";

export function AppShell({
  brand,
  logoUrl,
  nav,
  user,
  topRight,
  children,
  badge,
}: {
  brand: string;
  logoUrl: string | null;
  nav: NavItem[];
  user: { name: string | null; email: string; image: string | null; role: string };
  topRight?: ReactNode;
  children: ReactNode;
  badge?: string;
}) {
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-line bg-canvas p-3 lg:flex">
        <div className="mb-5 flex items-center justify-between px-2 pt-1">
          <Brand name={brand} logoUrl={logoUrl} />
        </div>
        {badge && <span className="eyebrow mb-3 ml-2 w-fit rounded-md border border-line px-2 py-0.5">{badge}</span>}
        <NavLinks items={nav} />
        <div className="card-2 mt-auto p-3">
          <div className="flex items-center gap-3">
            {user.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.image} alt="" className="h-9 w-9 rounded-full" />
            ) : (
              <span className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface font-bold text-zinc-200">
                {(user.name ?? user.email).charAt(0).toUpperCase()}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-white">{user.name ?? "Account"}</div>
              <div className="truncate text-xs text-zinc-400">{user.email}</div>
            </div>
            <form action={logout}>
              <button className="rounded-lg p-2 text-zinc-400 hover:bg-white/10 hover:text-white" title="Sign out" aria-label="Sign out">
                <LogOut className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-line bg-canvas/85 px-3 backdrop-blur sm:px-4 lg:px-8">
          <div className="min-w-0 lg:hidden">
            <Brand name={brand} logoUrl={logoUrl} />
          </div>
          <div className="hidden min-w-0 items-center gap-4 text-sm text-zinc-500 lg:flex">
            <Link href="/" className="shrink-0 hover:text-zinc-300">← Storefront</Link>
            <Breadcrumbs />
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <PaletteButton />
            {topRight}
          </div>
        </header>
        <nav aria-label="Sections" className="border-b border-line lg:hidden">
          <FadeScroller className="snap-tabs scroll-px-3 px-3 py-1.5">
            <NavLinks items={nav} horizontal />
          </FadeScroller>
        </nav>
        <main className="flex-1 px-3 py-4 sm:px-4 sm:py-6 lg:px-8">{children}</main>
      </div>
      <GlobalChrome canAdmin={user.role === "ADMIN" || user.role === "STAFF"} />
    </div>
  );
}
