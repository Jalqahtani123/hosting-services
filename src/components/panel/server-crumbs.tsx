"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { StatusBadge } from "@/components/ui/status";
import { buildCrumbs, localizeCrumbLabel } from "@/lib/command-search";
import { useT } from "@/components/i18n-provider";
import { cn } from "@/lib/utils";

/** Breadcrumb for the server panel (Dashboard / Servers / <name> / <tool>) with a compact switcher between the user's servers. */
export function ServerCrumbs({ serverId, serverName, tool, servers, backHref }: { serverId: string; serverName: string; tool: string; servers: { id: string; name: string; status: string }[]; backHref: string }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const crumbs = buildCrumbs(`/dashboard/servers/${serverId}`, { [serverId]: serverName }, tool);
  const staffBack = backHref.startsWith("/admin");
  return (
    <nav aria-label={t("shell.breadcrumb")} data-testid="server-crumbs" className="hidden items-center gap-1 border-b border-border-subtle px-4 py-2 text-xs text-text-secondary lg:flex lg:px-6">
      {staffBack && (
        <>
          <Link href={backHref} className="hover:text-text-secondary">{t("crumb.admin")}</Link>
          <ChevronRight className="h-3 w-3 rtl:rotate-180" />
        </>
      )}
      {crumbs.map((c, i) => {
        const isServer = c.label === serverName && i === crumbs.length - (tool ? 2 : 1);
        return (
          <span key={i} className="relative flex items-center gap-1" ref={isServer ? box : undefined}>
            {i > 0 && <ChevronRight className="h-3 w-3 rtl:rotate-180" />}
            {isServer && servers.length > 1 ? (
              <>
                <button type="button" data-testid="server-switcher" className="flex items-center gap-1 rounded px-1 font-semibold text-text-primary hover:bg-bg-elevated" aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen((v) => !v)}>
                  {c.label} <ChevronDown className={cn("h-3 w-3 transition", open && "rotate-180")} />
                </button>
                {open && (
                  <div role="listbox" className="absolute start-0 top-full z-40 mt-1 max-h-64 w-64 overflow-y-auto glass-elevated rounded-xl p-1 scrollbar-thin">
                    {servers.map((s) => (
                      <Link key={s.id} href={`/dashboard/servers/${s.id}`} role="option" aria-selected={s.id === serverId} onClick={() => setOpen(false)} className={cn("flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-sm hover:bg-bg-elevated", s.id === serverId ? "text-text-primary" : "text-text-secondary")}>
                        <span className="truncate">{s.name}</span>
                        <StatusBadge status={s.status} />
                      </Link>
                    ))}
                  </div>
                )}
              </>
            ) : c.href ? (
              <Link href={c.href} className="hover:text-text-secondary">{localizeCrumbLabel(c, t)}</Link>
            ) : (
              <span className="text-text-secondary" aria-current="page">{localizeCrumbLabel(c, t)}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}
