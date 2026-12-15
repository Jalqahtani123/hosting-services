"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { StatusBadge } from "@/components/ui/status";
import { buildCrumbs } from "@/lib/command-search";
import { cn } from "@/lib/utils";

/** Breadcrumb for the server panel (Dashboard / Servers / <name> / <tool>) with a compact switcher between the user's servers. */
export function ServerCrumbs({ serverId, serverName, tool, servers, backHref }: { serverId: string; serverName: string; tool: string; servers: { id: string; name: string; status: string }[]; backHref: string }) {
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
    <nav aria-label="Breadcrumb" data-testid="server-crumbs" className="hidden items-center gap-1 border-b border-white/5 px-4 py-2 text-xs text-slate-500 lg:flex lg:px-6">
      {staffBack && (
        <>
          <Link href={backHref} className="hover:text-slate-300">Admin</Link>
          <ChevronRight className="h-3 w-3" />
        </>
      )}
      {crumbs.map((c, i) => {
        const isServer = c.label === serverName && i === crumbs.length - (tool ? 2 : 1);
        return (
          <span key={i} className="relative flex items-center gap-1" ref={isServer ? box : undefined}>
            {i > 0 && <ChevronRight className="h-3 w-3" />}
            {isServer && servers.length > 1 ? (
              <>
                <button type="button" data-testid="server-switcher" className="flex items-center gap-1 rounded px-1 font-semibold text-slate-200 hover:bg-white/5" aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen((v) => !v)}>
                  {c.label} <ChevronDown className={cn("h-3 w-3 transition", open && "rotate-180")} />
                </button>
                {open && (
                  <div role="listbox" className="absolute left-0 top-full z-30 mt-1 max-h-64 w-64 overflow-y-auto rounded-xl border border-indigo-400/20 bg-[#121530] p-1 shadow-2xl scrollbar-thin">
                    {servers.map((s) => (
                      <Link key={s.id} href={`/dashboard/servers/${s.id}`} role="option" aria-selected={s.id === serverId} onClick={() => setOpen(false)} className={cn("flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-sm hover:bg-white/5", s.id === serverId ? "text-white" : "text-slate-300")}>
                        <span className="truncate">{s.name}</span>
                        <StatusBadge status={s.status} />
                      </Link>
                    ))}
                  </div>
                )}
              </>
            ) : c.href ? (
              <Link href={c.href} className="hover:text-slate-300">{c.label}</Link>
            ) : (
              <span className="text-slate-300" aria-current="page">{c.label}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}
