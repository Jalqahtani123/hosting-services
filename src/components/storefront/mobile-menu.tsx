"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { useFocusTrap } from "@/components/ui/primitives";
import { STORE_NAV } from "@/lib/store-routes";
import { translate, type Lang } from "@/lib/i18n-dict";

const ITEM = "flex min-h-11 items-center rounded-lg px-3 text-base font-medium text-text-primary hover:bg-text-primary/[0.06] aria-[current=page]:bg-accent-muted aria-[current=page]:text-accent-hover";

/** Storefront header menu below lg: hamburger + modal sheet (focus trap, Escape, backdrop and route change close it). */
export function MobileMenu({ lang, discordUrl, signedIn }: { lang: Lang; discordUrl: string | null; signedIn: boolean }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const panelId = useId();
  const tr = (key: string) => translate(lang, key);
  const close = () => setOpen(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => setOpen(false), [pathname]);
  useFocusTrap(open, box, close);
  return (
    <>
      <button
        type="button"
        data-testid="mobile-menu-button"
        className="-ms-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-text-primary/10 hover:text-text-primary lg:hidden"
        aria-label={tr("nav.menu.open")}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Menu className="h-5 w-5" />
      </button>
      {open && mounted &&
        createPortal(
          <div className="fixed inset-0 z-50 flex lg:hidden" data-storefront dir={lang === "ar" ? "rtl" : "ltr"} lang={lang}>
            <div ref={box} id={panelId} role="dialog" aria-modal="true" aria-label={tr("nav.menu.title")} className="glass-elevated lg-sheet menu-in flex h-full w-[min(20rem,85vw)] flex-col rounded-none border-y-0 border-s-0 pb-[env(safe-area-inset-bottom)]">
              <div className="flex items-center justify-between border-b border-border-subtle px-4 py-2">
                <span className="display text-lg">{tr("nav.menu")}</span>
                <button type="button" onClick={close} className="flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-text-primary/10 hover:text-text-primary" aria-label={tr("nav.menu.close")}>
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex-1 space-y-1 overflow-y-auto p-3 scrollbar-thin" aria-label={tr("nav.menu.title")}>
                {STORE_NAV.map((n) => (
                  <Link key={n.href} href={n.href} className={ITEM} aria-current={pathname === n.href ? "page" : undefined} onClick={close}>{tr(n.key)}</Link>
                ))}
                <Link href="/demo" className={ITEM} aria-current={pathname === "/demo" ? "page" : undefined} onClick={close}>{tr("demo.try")}</Link>
                {discordUrl && (
                  <a href={discordUrl} target="_blank" rel="noopener noreferrer" className={ITEM} onClick={close}>{tr("nav.discord")}</a>
                )}
              </nav>
              <div className="flex flex-col gap-2 border-t border-border-subtle p-3">
                {signedIn ? (
                  <Link href="/dashboard" className="btn-sand min-h-11 w-full" onClick={close}>{tr("nav.dashboard")}</Link>
                ) : (
                  <>
                    <Link href="/register" className="btn-sand min-h-11 w-full" onClick={close}>{tr("nav.start")}</Link>
                    <Link href="/login" className="btn-sand-ghost min-h-11 w-full" onClick={close}>{tr("nav.signin")}</Link>
                  </>
                )}
              </div>
            </div>
            <div className="fade-in flex-1 bg-bg-canvas/80" onClick={close} aria-hidden />
          </div>,
          document.body,
        )}
    </>
  );
}
