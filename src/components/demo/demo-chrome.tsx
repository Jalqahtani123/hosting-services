"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ArrowLeft, Check, Clock, Copy, Play, RotateCw, Search, Square, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { FadeScroller } from "@/components/ui/fade-scroller";
import { TOOL_ICONS } from "@/components/panel/icons";
import { pillStyle, useSlidingPill } from "@/components/panel/sliding-pill";
import { DEMO_ADDRESS, DEMO_MAX_PLAYERS, DEMO_RAM_MB, DEMO_SERVER_NAME, DEMO_TOOLS, pct, type DemoState, type DemoTabId, type Metrics } from "@/lib/demo-sim";
import { useDemo } from "./demo-context";
import { DemoMenu } from "./demo-menu";

/** Same dot colours as the real panel header (STATUS_DOT); the demo only ever shows these three states. */
const STATUS_DOT: Record<DemoState, string> = {
  ONLINE: "bg-status-online",
  STARTING: "bg-status-pending animate-pulse motion-reduce:animate-none",
  CRASHED: "bg-status-offline",
};

/** Desktop rail (lg and up), a twin of the real LeftRail: same classes, groups, icons and order. Buttons switch the tab in memory; nothing navigates. */
export function DemoRail({ tab, state, onPick, onSearch }: { tab: DemoTabId; state: DemoState; onPick: (id: DemoTabId) => void; onSearch: () => void }) {
  const { tr } = useDemo();
  const { ref, box, animate } = useSlidingPill(tab);
  return (
    <aside className="glass-surface flex h-full w-64 flex-col rounded-none border-y-0 border-s-0" data-testid="demo-rail">
      <div className="border-b border-border-subtle p-3">
        <div className="flex w-full items-center gap-3 rounded-lg p-1.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-bg-elevated font-medium text-text-primary" aria-hidden>D</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium tracking-tight text-text-primary">{DEMO_SERVER_NAME}</span>
            <span className="block text-[11px] text-text-secondary">{tr("demo.rail.sub")}</span>
          </span>
        </div>
        <div className="mt-2 flex items-center gap-1.5 px-1.5 text-xs text-text-secondary">
          <span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_DOT[state])} aria-hidden />
          {tr(`demo.status.${state}`)}
        </div>
        <button type="button" onClick={onSearch} className="mt-3 flex min-h-9 coarse:min-h-11 w-full items-center gap-2 rounded-lg border border-border-subtle bg-bg-inset px-3 text-sm text-text-secondary hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-primary" aria-haspopup="dialog" data-testid="demo-search-open">
          <Search className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-start">{tr("demo.search.button")}</span>
        </button>
      </div>
      <nav ref={ref as React.RefObject<HTMLElement>} className="relative min-h-0 flex-1 overflow-y-auto px-3 py-3 scrollbar-thin" aria-label={tr("demo.rail.label")}>
        {box && <span aria-hidden data-testid="rail-pill" className={cn("pointer-events-none absolute rounded-lg bg-bg-elevated before:absolute before:inset-y-1.5 before:start-0 before:w-[3px] before:rounded-full before:bg-accent-primary", animate && "pill-slide")} style={pillStyle(box)} />}
        <div role="tablist" aria-orientation="vertical" aria-label={tr("demo.tabs.label")}>
          {(["SERVER", "MANAGEMENT"] as const).map((group) => (
            <div key={group} role="presentation" className="mb-3">
              <div className="eyebrow mb-1 px-2 text-[10px]" aria-hidden>{tr(`demo.group.${group}`)}</div>
              {DEMO_TOOLS.filter((t) => t.group === group).map((t) => {
                const Icon = TOOL_ICONS[t.icon];
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    id={`demo-tab-${t.id}`}
                    aria-selected={active}
                    aria-controls={`demo-panel-${t.id}`}
                    data-demo-tab={t.id}
                    data-pill-active={active}
                    data-testid={`rail-tab-${t.id}`}
                    onClick={() => onPick(t.id as DemoTabId)}
                    className={cn("relative z-10 mb-0.5 flex w-full items-center gap-3 rounded-lg px-3 py-2 coarse:min-h-11 text-sm font-medium transition-colors", active ? (box ? "text-text-primary" : "bg-bg-elevated text-text-primary before:absolute before:inset-y-1.5 before:start-0 before:w-[3px] before:rounded-full before:bg-accent-primary") : "text-text-secondary hover:bg-bg-elevated hover:text-text-primary")}
                  >
                    <span className={cn("flex h-6 w-6 items-center justify-center", active ? "text-text-primary" : "text-text-secondary")}><Icon className="h-4 w-4" aria-hidden /></span>
                    <span className="flex-1 text-start">{tr(`demo.tab.${t.id}`)}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </nav>
      <Link href="/" className="flex items-center gap-2 border-t border-border-subtle px-5 py-3 text-sm text-text-secondary hover:text-text-primary min-h-11">
        <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden /> {tr("demo.rail.back")}
      </Link>
    </aside>
  );
}

/** Phone / tablet strip (below lg), a twin of the real ToolTabs: a snapping row of pills with a sliding fill. */
export function DemoPills({ tab, onPick }: { tab: DemoTabId; onPick: (id: DemoTabId) => void }) {
  const { tr } = useDemo();
  const { ref, box, animate } = useSlidingPill(tab);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[data-pill-active="true"]');
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ inline: "center", block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [tab, ref]);
  return (
    <nav aria-label={tr("demo.tabs.label")} className="border-b border-border-subtle lg:hidden" data-testid="tool-tabs">
      <FadeScroller innerRef={ref} className="snap-tabs relative scroll-px-4 px-3 py-1.5" role="tablist" aria-label={tr("demo.tabs.label")}>
        {box && <span aria-hidden data-testid="tool-pill" className={cn("pointer-events-none absolute rounded-lg bg-bg-elevated shadow-[inset_0_-2px_0_var(--accent)]", animate && "pill-slide")} style={pillStyle(box)} />}
        {DEMO_TOOLS.map((t) => {
          const Icon = TOOL_ICONS[t.icon];
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`demo-tab-m-${t.id}`}
              aria-selected={active}
              aria-controls={`demo-panel-${t.id}`}
              data-demo-tab={t.id}
              data-pill-active={active}
              data-testid={`tool-tab-${t.id}`}
              onClick={() => onPick(t.id as DemoTabId)}
              className={cn("tab-pill z-10 aria-selected:bg-transparent! aria-selected:shadow-none!", active && "text-text-primary")}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {tr(`demo.tab.${t.id}`)}
            </button>
          );
        })}
      </FadeScroller>
    </nav>
  );
}

/** Real header classes (without the sticky offset the demo banner would fight with). The power buttons are present but permanently switched off. */
export function DemoHeader({ state, copied, onCopy, tab, onPick, onReset, onSearch }: { state: DemoState; copied: boolean; onCopy: () => void; tab: DemoTabId; onPick: (id: DemoTabId) => void; onReset: () => void; onSearch: () => void }) {
  const { tr } = useDemo();
  const powerBtn = "inline-flex whitespace-nowrap min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 lg:min-h-9";
  const why = tr("demo.sandbox.power");
  return (
    <>
      <div data-testid="demo-panel-header" className="sticky top-0 z-30 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 rounded-none border-x-0 border-t-0 border-b border-border-subtle bg-bg-surface px-3 py-2 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:gap-x-4 lg:px-6 lg:py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <DemoMenu tab={tab} onPick={onPick} onReset={onReset} />
          <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-bg-elevated text-base font-medium text-text-primary sm:flex lg:h-11 lg:w-11" aria-hidden>D</span>
          <div className="min-w-0">
            <h1 className="display truncate text-base leading-tight lg:text-xl">{DEMO_SERVER_NAME}</h1>
            <div className="flex items-center gap-1.5 text-xs text-text-secondary" aria-live="polite">
              <span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_DOT[state])} aria-hidden />
              <span className="font-medium text-text-primary" data-testid="demo-status">{tr(`demo.status.${state}`)}</span>
              <span className="hidden min-w-0 flex-wrap items-center gap-1.5 sm:inline-flex"><span className="text-text-muted" data-contrast="keep" aria-hidden>·</span> {tr("demo.hdr.nodeLabel")}</span>
            </div>
          </div>
        </div>
        <button type="button" onClick={onSearch} className="flex h-11 w-11 items-center justify-center rounded-lg border border-border-subtle bg-bg-inset text-text-secondary hover:bg-bg-elevated hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-primary lg:hidden" aria-label={tr("demo.search.open")} aria-haspopup="dialog" data-testid="demo-search-open-m"><Search className="h-5 w-5" aria-hidden /></button>
        <div className="col-span-2 flex min-w-0 items-center lg:order-last lg:col-span-1" data-testid="header-address">
          <button type="button" onClick={onCopy} className="num font-mono inline-flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-elevated px-2 text-[11px] text-text-primary hover:border-border-strong lg:min-h-9 lg:w-auto lg:text-xs" aria-label={tr("demo.copy.label", { addr: DEMO_ADDRESS })} data-testid="demo-copy-ip">
            <span className="truncate" dir="ltr">{DEMO_ADDRESS}</span>
            {copied ? <Check className="h-3.5 w-3.5 shrink-0 text-status-online" aria-hidden /> : <Copy className="h-3.5 w-3.5 shrink-0 text-text-secondary" aria-hidden />}
          </button>
          <span className="sr-only" role="status">{copied ? tr("demo.copied") : ""}</span>
        </div>
        <div className="col-span-2 grid grid-cols-3 gap-2 lg:col-span-1 lg:flex" data-testid="demo-power">
          <button type="button" disabled aria-disabled="true" aria-describedby="demo-power-note" title={why} data-testid="demo-power-start" className={cn(powerBtn, "bg-accent-primary text-accent-text")}><Play className="h-4 w-4" aria-hidden /> {tr("demo.btn.start")}</button>
          <button type="button" disabled aria-disabled="true" aria-describedby="demo-power-note" title={why} data-testid="demo-power-restart" className={cn(powerBtn, "border border-border-strong bg-bg-elevated text-text-primary")}><RotateCw className="h-4 w-4" aria-hidden /> {tr("demo.btn.restart")}</button>
          <button type="button" disabled aria-disabled="true" aria-describedby="demo-power-note" title={why} data-testid="demo-power-stop" className={cn(powerBtn, "border border-border-subtle bg-transparent text-text-primary")}><Square className="h-4 w-4" aria-hidden /> {tr("demo.btn.stop")}</button>
        </div>
      </div>
      <p id="demo-power-note" role="note" className="border-b border-border-subtle px-3 py-1.5 text-[11px] leading-snug text-text-secondary lg:px-6 lg:text-xs" data-testid="demo-power-note">{why}</p>
    </>
  );
}

function Chip({ label, className, children, testId }: { label: string; className?: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className={cn("card-2 w-[112px] min-w-0 px-3 py-2 lg:w-auto", className)} data-testid={testId}>
      <div className="eyebrow mb-0.5 text-[10px]">{label}</div>
      {children}
    </div>
  );
}

/** "of {max}" with the number/unit run isolated left-to-right inside the page's own direction, so Arabic reads in order. */
function ofLabel(tr: (key: string, vars?: Record<string, string | number>) => string, max: string) {
  const [before = "", after = ""] = tr("demo.sum.of", { max: "\u0000" }).split("\u0000");
  return <>{before}<bdi dir="ltr">{max}</bdi>{after}</>;
}

function Gauge({ value, limitLabel, pctValue }: { value: string; limitLabel: React.ReactNode; pctValue: number }) {
  return (
    <>
      <div className="num font-mono truncate text-sm font-semibold text-text-primary" dir="ltr">{value}</div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-bg-elevated" aria-hidden>
        <div className="h-full rounded-full bg-accent-primary transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${pctValue}%` }} />
      </div>
      <div className="num mt-0.5 text-[10px] leading-tight text-text-secondary">{limitLabel}</div>
    </>
  );
}

const DEMO_CPU_MAX = 200;
const DEMO_DISK_MB = 1860;
const DEMO_DISK_MAX_MB = 25 * 1024;

/** Twin of ServerSummary: Players, TPS, CPU, RAM, Disk, Uptime, fed by the deterministic simulated metrics. */
export function DemoSummary({ state, metrics }: { state: DemoState; metrics: Metrics }) {
  const { tr } = useDemo();
  const live = state === "ONLINE";
  const dash = "-";
  return (
    <div data-testid="server-summary" aria-label={tr("demo.sum.label")} role="group" className="snap-tabs scroll-px-3 border-b border-border-subtle px-3 py-2 lg:grid lg:grid-cols-6 lg:gap-2 lg:overflow-visible lg:px-6 lg:py-3">
      <Chip label={tr("demo.meter.players")} testId="demo-players">
        <div className="num flex items-center gap-1.5 text-sm font-semibold tabular-nums text-text-primary" dir="ltr"><Users className="h-3.5 w-3.5 text-text-secondary" aria-hidden /> {live ? `${metrics.players} / ${DEMO_MAX_PLAYERS}` : dash}</div>
      </Chip>
      <Chip label={tr("demo.meter.tps")} testId="demo-tps">
        <div className={cn("num text-sm font-semibold", live ? "text-text-primary" : "text-text-secondary")} dir="ltr">{live ? metrics.tps.toFixed(1) : dash}</div>
        <div className="mt-0.5 text-[10px] text-text-secondary">{tr("demo.sum.tpsHint")}</div>
      </Chip>
      <Chip label={tr("demo.meter.cpu")} testId="demo-cpu">
        <Gauge value={live ? `${metrics.cpu}%` : dash} limitLabel={ofLabel(tr, `${DEMO_CPU_MAX}% (2 vCPU)`)} pctValue={live ? pct(metrics.cpu, DEMO_CPU_MAX) : 0} />
      </Chip>
      <Chip label={tr("demo.meter.ram")} testId="demo-ram">
        <Gauge value={live ? `${metrics.ramMb.toLocaleString("en-US")} MB` : dash} limitLabel={ofLabel(tr, `${DEMO_RAM_MB.toLocaleString("en-US")} MB`)} pctValue={live ? pct(metrics.ramMb, DEMO_RAM_MB) : 0} />
      </Chip>
      <Chip label={tr("demo.sum.disk")} testId="demo-disk">
        <Gauge value={`${DEMO_DISK_MB.toLocaleString("en-US")} MB`} limitLabel={ofLabel(tr, "25 GB")} pctValue={pct(DEMO_DISK_MB, DEMO_DISK_MAX_MB)} />
      </Chip>
      <Chip label={tr("demo.sum.uptime")} testId="demo-uptime">
        <div className="num flex items-center gap-1 text-sm font-semibold text-text-primary"><Clock className="h-3.5 w-3.5 text-text-secondary" aria-hidden /> {live ? tr("demo.sum.uptimeVal", { h: 3, m: 12 }) : dash}</div>
      </Chip>
    </div>
  );
}
