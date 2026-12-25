"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ChevronDown, Lock, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { CopyButton } from "@/components/ui/primitives";
import { SignOutButton } from "@/components/sign-out-button";
import { StatusBadge } from "@/components/ui/status";
import { TOOLS, toolLabel, type ToolDef, type ToolId } from "./tools";
import { TOOL_ICONS } from "./icons";
import { useImageOk } from "./use-image-ok";
import { pillStyle, useSlidingPill } from "./sliding-pill";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";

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
  tools = TOOLS,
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
  tools?: ToolDef[];
}) {
  const { t, lang } = useT();
  const [switcher, setSwitcher] = useState(false);
  const icon = useImageOk(iconUrl);
  const { ref: navRef, box, animate } = useSlidingPill(tool);
  return (
    <aside className="glass-surface flex h-full w-64 flex-col rounded-none border-y-0 border-s-0">
      <div className="relative border-b border-border-subtle p-3">
        {onClose && (
          <button className="touch-target absolute end-2 top-2 rounded p-1 text-text-secondary hover:text-text-primary" onClick={onClose} aria-label={t("panel.closeMenu")}><X className="h-4 w-4" /></button>
        )}
        <button onClick={() => setSwitcher((v) => !v)} className="flex w-full items-center gap-3 rounded-lg p-1.5 text-start hover:bg-bg-elevated" aria-expanded={switcher} aria-label={t("panel.switch")}>
          {icon.ok ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img ref={icon.ref} src={iconUrl} alt="" className="h-10 w-10 rounded-lg bg-bg-inset [image-rendering:pixelated]" onError={icon.onError} />
          ) : (
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-bg-elevated font-medium text-text-primary">{serverName.charAt(0).toUpperCase()}</span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium tracking-tight text-text-primary">{serverName}</span>
            <span className="block text-[11px] text-text-secondary">{t("panel.control")}</span>
          </span>
          <ChevronDown className={cn("h-4 w-4 text-text-secondary transition-colors", switcher && "rotate-180")} />
        </button>
        <div className="mt-2 flex items-center justify-between px-1.5">
          <StatusBadge status={status} />
          <CopyButton className="font-mono" value={serverId} label={serverId.slice(-8)} />
        </div>
        {switcher && (
          <div className="absolute inset-x-3 top-full z-20 mt-1 max-h-72 overflow-y-auto glass-elevated rounded-xl p-1 scrollbar-thin">
            {servers.map((s) => (
              <Link key={s.id} href={`/dashboard/servers/${s.id}`} className={cn("flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm hover:bg-bg-elevated", s.id === serverId ? "text-text-primary" : "text-text-secondary")}>
                <span className="truncate">{s.name}</span>
                <StatusBadge status={s.status} />
              </Link>
            ))}
          </div>
        )}
      </div>
      <div className="p-3">
        <button onClick={onSearch} data-palette-trigger className="flex w-full items-center gap-2 rounded-lg border border-border-subtle bg-bg-inset px-3 py-2 text-sm text-text-secondary hover:text-text-primary">
          <Search className="h-4 w-4" />
          <span className="flex-1 text-start">{t("panel.searchPage")}</span>
          <kbd dir="ltr" className="rounded border border-border-subtle px-1 text-[10px]">Ctrl K</kbd>
        </button>
      </div>
      <nav ref={navRef as React.RefObject<HTMLElement>} className="relative min-h-0 flex-1 overflow-y-auto px-3 pb-3 scrollbar-thin" aria-label={t("panel.toolsNav")}>
        {box && <span aria-hidden data-testid="rail-pill" className={cn("pointer-events-none absolute rounded-lg bg-bg-elevated before:absolute before:inset-y-1.5 before:start-0 before:w-[3px] before:rounded-full before:bg-accent-primary", animate && "pill-slide")} style={pillStyle(box)} />}
        {(["SERVER", "MANAGEMENT"] as const).map((group) => (
          <div key={group} className="mb-3">
            <div className="eyebrow mb-1 px-2 text-[10px]">{t(group === "SERVER" ? "panel.group.server" : "panel.group.management")}</div>
            {tools.filter((d) => d.group === group).map((d) => {
              const Icon = TOOL_ICONS[d.icon];
              const lock = locks[d.id];
              const active = tool === d.id;
              return (
                <button
                  key={d.id}
                  title={lock ? localizeMessage(lang, lock) : undefined}
                  onClick={() => !lock && onPick(d.id)}
                  data-pill-active={active}
                  data-testid={`rail-tab-${d.id}`}
                  className={cn(
                    "relative z-10 mb-0.5 flex w-full items-center gap-3 rounded-lg px-3 py-2 coarse:min-h-11 text-sm font-medium transition-colors",
                    active ? (box ? "text-text-primary" : "bg-bg-elevated text-text-primary before:absolute before:inset-y-1.5 before:start-0 before:w-[3px] before:rounded-full before:bg-accent-primary") : "text-text-secondary hover:bg-bg-elevated hover:text-text-primary",
                    lock && "cursor-not-allowed opacity-40 hover:bg-transparent",
                  )}
                  aria-current={active ? "page" : undefined}
                >
                  <span className={cn("flex h-6 w-6 items-center justify-center", active ? "text-text-primary" : "text-text-secondary")}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="flex-1 text-start">{toolLabel(t, d)}</span>
                  {lock && <Lock className="h-3 w-3" />}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      <Link href={backHref} className="flex items-center gap-2 border-t border-border-subtle px-5 py-3 text-sm text-text-secondary hover:text-text-primary min-h-11">
        <ArrowLeft className="h-4 w-4 rtl:rotate-180" /> {backLabel}
      </Link>
      <SignOutButton variant="row" lang={lang} />
    </aside>
  );
}
