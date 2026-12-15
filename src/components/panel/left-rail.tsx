"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ChevronDown, Lock, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { CopyButton } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status";
import { TOOLS, type ToolId } from "./tools";
import { TOOL_ICONS } from "./icons";
import { useImageOk } from "./use-image-ok";
import { pillStyle, useSlidingPill } from "./sliding-pill";

export function LeftRail({
  serverId,
  serverName,
  status,
  iconUrl,
  servers,
  tool,
  locks,
  onPick,
  onSearch,
  backHref,
  backLabel,
  onClose,
}: {
  serverId: string;
  serverName: string;
  status: string;
  iconUrl: string;
  servers: { id: string; name: string; status: string }[];
  tool: ToolId;
  locks: Record<ToolId, string | null>;
  onPick: (id: ToolId) => void;
  onSearch: () => void;
  backHref: string;
  backLabel: string;
  onClose?: () => void;
}) {
  const [switcher, setSwitcher] = useState(false);
  const icon = useImageOk(iconUrl);
  const { ref: navRef, box, animate } = useSlidingPill(tool);
  return (
    <aside className="flex h-full w-64 flex-col border-r border-indigo-400/10 bg-[#0b0d1d]">
      <div className="relative border-b border-white/5 p-3">
        {onClose && (
          <button className="absolute right-2 top-2 rounded p-1 text-slate-400 hover:text-white" onClick={onClose} aria-label="Close menu"><X className="h-4 w-4" /></button>
        )}
        <button onClick={() => setSwitcher((v) => !v)} className="flex w-full items-center gap-3 rounded-xl p-1.5 text-left hover:bg-white/5" aria-expanded={switcher} aria-label="Switch server">
          {icon.ok ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img ref={icon.ref} src={iconUrl} alt="" className="h-10 w-10 rounded-lg bg-black/40 [image-rendering:pixelated]" onError={icon.onError} />
          ) : (
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-500 font-bold text-white">{serverName.charAt(0).toUpperCase()}</span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate font-bold text-white">{serverName}</span>
            <span className="block text-[11px] text-slate-500">Server control</span>
          </span>
          <ChevronDown className={cn("h-4 w-4 text-slate-500 transition", switcher && "rotate-180")} />
        </button>
        <div className="mt-2 flex items-center justify-between px-1.5">
          <StatusBadge status={status} />
          <CopyButton value={serverId} label={serverId.slice(-8)} />
        </div>
        {switcher && (
          <div className="absolute left-3 right-3 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-indigo-400/20 bg-[#121530] p-1 shadow-2xl scrollbar-thin">
            {servers.map((s) => (
              <Link key={s.id} href={`/dashboard/servers/${s.id}`} className={cn("flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm hover:bg-white/5", s.id === serverId ? "text-white" : "text-slate-300")}>
                <span className="truncate">{s.name}</span>
                <StatusBadge status={s.status} />
              </Link>
            ))}
          </div>
        )}
      </div>
      <div className="p-3">
        <button onClick={onSearch} className="flex w-full items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-400 hover:text-white">
          <Search className="h-4 w-4" />
          <span className="flex-1 text-left">Search server page</span>
          <kbd className="rounded border border-white/10 px-1 text-[10px]">Ctrl K</kbd>
        </button>
      </div>
      <nav ref={navRef as React.RefObject<HTMLElement>} className="relative min-h-0 flex-1 overflow-y-auto px-3 pb-3 scrollbar-thin" aria-label="Server tools">
        {box && <span aria-hidden data-testid="rail-pill" className={cn("pointer-events-none absolute rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/20", animate && "pill-slide")} style={pillStyle(box)} />}
        {(["SERVER", "MANAGEMENT"] as const).map((group) => (
          <div key={group} className="mb-3">
            <div className="mb-1 px-2 text-[10px] font-bold tracking-widest text-slate-500">{group}</div>
            {TOOLS.filter((t) => t.group === group).map((t) => {
              const Icon = TOOL_ICONS[t.icon];
              const lock = locks[t.id];
              const active = tool === t.id;
              return (
                <button
                  key={t.id}
                  title={lock ?? undefined}
                  onClick={() => !lock && onPick(t.id)}
                  data-pill-active={active}
                  data-testid={`rail-tab-${t.id}`}
                  className={cn(
                    "relative z-10 mb-0.5 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors",
                    active ? (box ? "text-white" : "bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-500/20") : "text-slate-300 hover:bg-white/5 hover:text-white",
                    lock && "cursor-not-allowed opacity-40 hover:bg-transparent",
                  )}
                  aria-current={active ? "page" : undefined}
                >
                  <span className={cn("flex h-7 w-7 items-center justify-center rounded-lg", active ? "bg-white/15" : "bg-white/5")}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="flex-1 text-left">{t.label}</span>
                  {lock && <Lock className="h-3 w-3" />}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      <Link href={backHref} className="flex items-center gap-2 border-t border-white/5 px-5 py-3 text-sm text-slate-400 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> {backLabel}
      </Link>
    </aside>
  );
}
