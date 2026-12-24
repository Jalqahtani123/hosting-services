"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Menu, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Modal } from "@/components/ui/primitives";
import { TOOL_ICONS } from "@/components/panel/icons";
import { DEMO_SERVER_NAME, DEMO_TOOLS, type DemoTabId } from "@/lib/demo-sim";
import { useDemo } from "./demo-context";

/** Left (right in RTL) sheet for the phone header: the rail's tabs, grouped, as plain buttons. Built on the shared Modal, so it traps focus, closes on Escape / backdrop and hands focus back to the hamburger. */
export function DemoMenu({ tab, onPick, onReset }: { tab: DemoTabId; onPick: (id: DemoTabId) => void; onReset: () => void }) {
  const { tr, lang } = useDemo();
  const [open, setOpen] = useState(false);

  /* The button disappears at lg: if the viewport grows while the sheet is open (rotation, resize) the sheet must go too. */
  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = (e: MediaQueryListEvent) => e.matches && setOpen(false);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [open]);

  /* Not `autoFocus`: that runs during commit, before the Modal's focus trap records the opener, so Escape would hand focus back to a button that no longer exists. */
  useEffect(() => {
    if (open) document.querySelector<HTMLElement>('#demo-menu-drawer [aria-current="page"]')?.focus();
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-bg-inset text-text-secondary hover:bg-bg-elevated hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-primary lg:hidden"
        aria-label={tr("demo.menu.open")}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? "demo-menu-drawer" : undefined}
        data-testid="demo-menu-button"
      >
        <Menu className="h-5 w-5" aria-hidden />
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={tr("demo.rail.label")}
        dir={lang === "ar" ? "rtl" : "ltr"}
        lang={lang}
        closeLabel={tr("demo.fm.close")}
        backdropClassName="items-stretch! justify-start! p-0! sm:p-0! lg:hidden"
        panelClassName="h-dvh! max-h-dvh! w-80! max-w-[88vw]! rounded-none! p-3! sm:p-3! flex! flex-col"
      >
        <div id="demo-menu-drawer" data-testid="demo-menu-drawer" className="flex min-h-0 flex-1 flex-col">
          <p className="mb-2 truncate px-2 text-xs text-text-secondary">{DEMO_SERVER_NAME}</p>
          <nav aria-label={tr("demo.rail.label")} className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
            {(["SERVER", "MANAGEMENT"] as const).map((group) => (
              <div key={group} className="mb-3">
                <div className="eyebrow mb-1 px-2 text-[10px]" aria-hidden>{tr(`demo.group.${group}`)}</div>
                {DEMO_TOOLS.filter((t) => t.group === group).map((t) => {
                  const Icon = TOOL_ICONS[t.icon];
                  const active = tab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-current={active ? "page" : undefined}
                      data-demo-tab={t.id}
                      data-testid={`demo-menu-tab-${t.id}`}
                      onClick={() => {
                        setOpen(false);
                        onPick(t.id as DemoTabId);
                      }}
                      className={cn("relative mb-0.5 flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors", active ? "bg-bg-elevated text-text-primary before:absolute before:inset-y-1.5 before:start-0 before:w-[3px] before:rounded-full before:bg-accent-primary" : "text-text-secondary hover:bg-bg-elevated hover:text-text-primary")}
                    >
                      <span className={cn("flex h-6 w-6 items-center justify-center", active ? "text-text-primary" : "text-text-secondary")}><Icon className="h-4 w-4" aria-hidden /></span>
                      <span className="flex-1 text-start">{tr(`demo.tab.${t.id}`)}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="flex gap-2 border-t border-border-subtle pt-3 pb-[max(0rem,env(safe-area-inset-bottom))]">
            <button type="button" onClick={() => { setOpen(false); onReset(); }} className="btn-ghost btn-sm min-h-11 flex-1 whitespace-nowrap" data-testid="demo-menu-reset"><RefreshCw className="h-4 w-4" aria-hidden /> {tr("demo.reset")}</button>
            <Link href="/plans" className="btn-primary btn-sm min-h-11 flex-[2] px-2 text-center leading-tight" data-testid="demo-menu-deploy">{tr("demo.deploy")}</Link>
          </div>
        </div>
      </Modal>
    </>
  );
}
