"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { HelpCircle, Menu, MoreVertical, Play, RotateCw, Search, Skull, Square } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ServerBadges } from "@/components/ui/badges";
import { serverPower } from "@/actions/server";
import { dnsBadgeModel } from "@/lib/dns-badge";
import type { PowerAction, Telemetry } from "@/lib/provisioner/types";
import { cn } from "@/lib/utils";
import type { CtrlServer } from "../server/types";
import { useImageOk } from "./use-image-ok";
import { DnsBadge } from "./dns-badge";
import { HowToJoin } from "./how-to-join";
import { TrialBadge, KeepTrialButton } from "@/components/dashboard/trial-keep";
import { connectAddresses } from "@/lib/connect-address";
import { AddressPill, ServerSummary } from "./header-summary";
import { isProxy } from "@/lib/minecraft";
import type { ToolId } from "./tools";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";

/** Emerald only when the server is really up; everything else stays neutral, warm or cold. */
const STATUS_DOT: Record<string, string> = {
  RUNNING: "bg-status-online",
  STARTING: "bg-status-pending animate-pulse motion-reduce:animate-none",
  STOPPING: "bg-status-pending animate-pulse motion-reduce:animate-none",
  INSTALLING: "bg-text-muted animate-pulse motion-reduce:animate-none",
  CRASHED: "bg-status-offline",
  SUSPENDED: "bg-status-pending",
};
const STATUS_KEYS = ["RUNNING", "STARTING", "STOPPING", "STOPPED", "INSTALLING", "CRASHED", "SUSPENDED"];

type Attention = { key: string; label: string; title: string; dot: string };

/** Problems worth a glance on a phone, where the full badges live in the overflow menu: grace period and DNS trouble (a suspension already shows in the title row). */
function attentionChips(server: CtrlServer, isStaff: boolean, t: (key: string) => string, lang: "en" | "ar"): Attention[] {
  const out: Attention[] = [];
  if (server.billingState === "GRACE_PERIOD") out.push({ key: "grace", label: t("panel.grace.chip"), title: t("badge.GRACE.title"), dot: "bg-status-offline" });
  if (server.subdomain) {
    const dns = dnsBadgeModel({ status: server.dnsStatus, error: server.dnsError, isStaff });
    if (dns.tone === "error") out.push({ key: "dns", label: "DNS", title: localizeMessage(lang, dns.label), dot: "bg-status-offline" });
  }
  return out;
}

function fmtUptime(s: number, lang: "en" | "ar") {
  if (s <= 0) return "-";
  if (lang === "ar") {
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    return d ? `${d}ي ${h}س ${m}د` : h ? `${h}س ${m}د` : `${m}د ${s % 60}ث`;
  }
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

export function PanelHeader({
  server,
  status,
  latest,
  iconUrl,
  domainSuffix,
  canPower,
  canKill,
  isStaff,
  isOwner,
  welcome,
  onMenu,
  onSearch,
  onTool,
}: {
  server: CtrlServer;
  status: string;
  latest: Telemetry | null;
  history: Telemetry[];
  iconUrl: string;
  domainSuffix: string;
  canPower: boolean;
  canKill: boolean;
  canSettings: boolean;
  isStaff: boolean;
  isOwner: boolean;
  welcome: boolean;
  onMenu?: () => void;
  /** Opens the Ctrl+K palette; shown below `lg`, where the rail search button is behind the menu. */
  onSearch?: () => void;
  onTool?: (id: ToolId) => void;
}) {
  const router = useRouter();
  const { t, lang } = useT();
  const [joinOpen, setJoinOpen] = useState(false);
  // Auto-open the join guide once per server after checkout (?welcome=1), never again on reloads.
  useEffect(() => {
    if (!welcome) return;
    const key = `welcomed:${server.id}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      /* private mode */
    }
    setJoinOpen(true);
  }, [welcome, server.id]);
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [now, setNow] = useState<number | null>(null);
  const icon = useImageOk(iconUrl);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const uptime = latest && latest.uptimeSec > 0 && now ? latest.uptimeSec + Math.max(0, Math.floor((now - latest.at) / 1000)) : 0;
  const running = status === "RUNNING" || status === "STARTING";
  const locked = status === "SUSPENDED" || status === "INSTALLING";
  const conn = connectAddresses(server, domainSuffix);
  const go = (a: PowerAction) => run(() => serverPower(server.id, a));

  const [menuOpen, setMenuOpen] = useState(false);
  const menuBox = useRef<HTMLDivElement>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const menuItems = () => Array.from(menuBox.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
  const closeMenu = (refocus: boolean) => {
    setMenuOpen(false);
    if (refocus) menuBtn.current?.focus();
  };
  useEffect(() => {
    if (!menuOpen) return;
    menuItems()[0]?.focus();
    const close = (e: MouseEvent) => !menuBox.current?.contains(e.target as Node) && setMenuOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") return closeMenu(true);
      if (e.key === "Tab") return closeMenu(true); // leaving the menu with Tab closes it and returns focus to its button
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      const items = menuItems();
      if (!items.length) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next].focus();
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", key);
    };
  }, [menuOpen]);
  const attention = attentionChips(server, isStaff, t, lang);
  const nodeLabel = server.nodeLabel ?? (server.provisioner === "CRAFTY" ? "Crafty" : server.provisioner === "MANAGED" ? t("panel.hostingNode") : t("dash.card.external"));
  const powerBtn = "press inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 lg:min-h-9";

  return (
    <>
      <div data-testid="panel-header" className="lg-bar sticky top-0 z-30 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 rounded-none border-x-0 border-t-0 border-b border-border-subtle bg-bg-surface px-3 py-2 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto] lg:gap-x-4 lg:px-6 lg:py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {onMenu && (
            <button type="button" className="-ms-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-elevated hover:text-text-primary lg:hidden" onClick={onMenu} aria-label={t("panel.openMenu")}>
              <Menu className="h-5 w-5" />
            </button>
          )}
          {icon.ok ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img ref={icon.ref} src={iconUrl} alt="" className="hidden h-9 w-9 shrink-0 rounded-lg bg-bg-inset [image-rendering:pixelated] sm:block lg:h-11 lg:w-11" onError={icon.onError} />
          ) : (
            <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-bg-elevated text-base font-medium text-text-primary sm:flex lg:h-11 lg:w-11">{server.name.charAt(0).toUpperCase()}</span>
          )}
          <div className="min-w-0">
            <h1 className="display truncate text-base leading-tight lg:text-xl">{server.name}</h1>
            <div className="flex items-center gap-1.5 text-xs text-text-secondary">
              <span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_DOT[status] ?? "bg-text-muted")} aria-hidden />
              <span className="font-medium text-text-primary">{STATUS_KEYS.includes(status) ? t(`panel.status.${status}`) : status}</span>
              <span className="hidden min-w-0 flex-wrap items-center gap-1.5 sm:inline-flex">
                <span className="text-text-muted" data-contrast="keep" aria-hidden>·</span> {nodeLabel}
                <DnsBadge server={server} isStaff={isStaff} />
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 lg:order-last">
          {server.isTrial && <TrialBadge trialEndsAt={server.trialEndsAt} className="max-w-[9.5rem] truncate" />}
          {attention.map((a) => (
            <span key={a.key} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-border-subtle bg-bg-elevated px-2 py-1 text-[11px] font-medium tabular-nums text-text-primary sm:hidden" title={a.title} data-testid={`header-attention-${a.key}`}>
              <span className={cn("h-1.5 w-1.5 rounded-full", a.dot)} aria-hidden /> {a.label}
            </span>
          ))}
          {onSearch && (
            <button type="button" data-palette-trigger data-testid="panel-search-button" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-elevated hover:text-text-primary lg:hidden" onClick={onSearch} aria-label={t("palette.btnAria")} aria-haspopup="dialog">
              <Search className="h-5 w-5" aria-hidden />
            </button>
          )}
          <div ref={menuBox} className="relative">
            <button ref={menuBtn} type="button" className="flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-elevated hover:text-text-primary lg:h-10 lg:w-10" aria-haspopup="menu" aria-expanded={menuOpen} aria-label={t("panel.moreActions")} onClick={() => setMenuOpen((v) => !v)}>
              <MoreVertical className="h-5 w-5" />
            </button>
            {menuOpen && (
              <div className="absolute end-0 top-full z-40 mt-1 w-64 glass-elevated rounded-xl p-1.5">
                <div className="space-y-1.5 border-b border-border-subtle px-2.5 pb-2 pt-1.5 text-xs text-text-secondary">
                  <div>{t("panel.node")} <span className="text-text-primary"><bdi>{nodeLabel}</bdi></span></div>
                  <ServerBadges source={{ billingState: server.billingState, status: server.status, dnsStatus: server.dnsStatus, subdomain: server.subdomain, port: server.port, provisioner: server.provisioner, isOwner, isStaffViewer: isStaff }} />
                </div>
                {server.isTrial && isOwner && (
                  <div className="px-1.5 pb-1.5 pt-1">
                    <KeepTrialButton className="w-full" serverId={server.id} serverName={server.name} price={server.monthlyPrice} />
                  </div>
                )}
                <div role="menu" aria-label={t("panel.serverActions")} className="pt-1">
                  <button role="menuitem" type="button" className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-start text-sm text-text-primary hover:bg-bg-elevated" onClick={() => { closeMenu(false); setJoinOpen(true); }} title={t("panel.joinTitle")}>
                    <HelpCircle className="h-4 w-4 text-text-secondary" /> {t("panel.joinBtn")}
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-start text-sm text-status-offline hover:bg-status-offline/10 disabled:cursor-not-allowed disabled:opacity-40"
                    disabled={!canKill || pending || status === "STOPPED" || status === "INSTALLING"}
                    onClick={async () => {
                      closeMenu(false);
                      if (await confirm({ title: t("panel.kill.title"), body: t("panel.kill.body"), confirmLabel: t("panel.kill.btn") })) go("kill");
                    }}
                    title={t("panel.kill.hint")}
                  >
                    <Skull className="h-4 w-4" /> {t("panel.kill.btn")}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        <AddressPill address={conn} className="col-span-2 lg:col-span-1" />
        <div className="col-span-2 grid grid-cols-3 gap-2 lg:col-span-1 lg:flex">
          <button className={cn(powerBtn, "bg-accent-primary text-accent-text hover:bg-accent-strong")} disabled={!canPower || pending || locked || running} onClick={() => go("start")} title={t("panel.start.hint")}>
            <Play className="h-4 w-4 rtl:-scale-x-100" /> {t("dash.card.start")}
          </button>
          <button className={cn(powerBtn, "border border-border-strong bg-bg-elevated text-text-primary hover:border-accent-primary/60")} disabled={!canPower || pending || locked || !running} onClick={() => go("restart")} title={t("panel.restart.hint")}>
            <RotateCw className="h-4 w-4" /> {t("dash.card.restart")}
          </button>
          <button className={cn(powerBtn, "border border-border-subtle bg-transparent text-text-primary hover:bg-bg-elevated")} disabled={!canPower || pending || locked || status === "STOPPED"} onClick={() => go("stop")} title={t("panel.stop.hint")}>
            <Square className="h-4 w-4" /> {t("panel.stop")}
          </button>
        </div>
      </div>
      <ServerSummary
        uptimeLabel={fmtUptime(uptime, lang)}
        running={running}
        latest={latest}
        limits={{ cpuCores: server.cpuCores, ramGb: server.ramGb, storageGb: server.storageGb }}
        showTps={!isProxy(server.software)}
      />
      <HowToJoin
        open={joinOpen}
        onClose={() => {
          setJoinOpen(false);
          // drop ?welcome=1 from the address bar
          if (welcome) {
            const url = new URL(window.location.href);
            url.searchParams.delete("welcome");
            router.replace(url.pathname + url.search, { scroll: false });
          }
        }}
        server={server}
        domainSuffix={domainSuffix}
        onTool={onTool && ((id) => { setJoinOpen(false); onTool(id); })}
      />
    </>
  );
}
