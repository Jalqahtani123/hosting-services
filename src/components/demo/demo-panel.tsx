"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Copy, Play, RefreshCw, RotateCw, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DEMO_ADDRESS,
  DEMO_CRASH_LOG,
  DEMO_HOST,
  DEMO_RAM_MB,
  DEMO_TAB_IDS,
  TRANSITION_MS,
  crashTransition,
  fixTransition,
  isBusy,
  pct,
  powerTransition,
  runDemoCommand,
  sampleMetrics,
  type DemoState,
  type DemoTabId,
  type PowerAction,
} from "@/lib/demo-sim";
import { translate, type Lang } from "@/lib/i18n-dict";
import { DoctorSection } from "./demo-doctor";
import { FilesTab } from "./demo-files-tab";
import { MotdTab, PacksTab, ToolsTab } from "./demo-tabs";

const STATUS_DOT: Record<DemoState, string> = {
  OFFLINE: "bg-zinc-500",
  STARTING: "bg-amber-400",
  ONLINE: "bg-emerald-400",
  STOPPING: "bg-amber-400",
  RESTARTING: "bg-amber-400",
  CRASHED: "bg-red-500",
};

const BOOT_LINES = [
  "[12:00:01] [Server thread/INFO]: Done (3.2s)! For help, type \"help\"",
  "[12:00:14] [Server thread/INFO]: Steve joined the game",
  "[12:00:15] [Server thread/INFO]: Alex joined the game",
];
const MAX_LINES = 200;

function Meter({ label, value, pctValue, testId }: { label: string; value: string; pctValue: number; testId: string }) {
  return (
    <div className="card-2 min-w-0 px-3 py-3" data-testid={testId}>
      <div className="eyebrow !text-[10px]">{label}</div>
      <div className="num mt-1 text-start text-sm font-semibold text-ice" dir="ltr">{value}</div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-ice transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${pctValue}%` }} />
      </div>
    </div>
  );
}

function Sim({ lang, initialTab }: { lang: Lang; initialTab: DemoTabId }) {
  const tr = (k: string) => translate(lang, k);
  const trv = (k: string, vars: Record<string, string | number>) => translate(lang, k, vars);
  const [tab, setTab] = useState<DemoTabId>(initialTab);
  const [state, setState] = useState<DemoState>("ONLINE");
  const [tick, setTick] = useState(0);
  const [lines, setLines] = useState<string[]>(BOOT_LINES);
  const [cmd, setCmd] = useState("");
  const [crashed, setCrashed] = useState(false);
  const [copied, setCopied] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const logEnd = useRef<HTMLDivElement>(null);

  const metrics = sampleMetrics(state, tick);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1500);
    const pending = timers.current;
    return () => {
      clearInterval(id);
      pending.forEach(clearTimeout);
    };
  }, []);

  useEffect(() => {
    const el = logEnd.current?.parentElement;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const log = useCallback((...add: string[]) => setLines((l) => [...l, ...add].slice(-MAX_LINES)), []);
  const later = useCallback((fn: () => void) => {
    timers.current.push(setTimeout(fn, TRANSITION_MS));
  }, []);

  const power = (action: PowerAction) => {
    const t = powerTransition(state, action);
    if (!t) return;
    setCrashed(false);
    setState(t.during);
    log(action === "stop" ? "[Server thread/INFO]: Stopping server" : action === "start" ? "[Server thread/INFO]: Starting minecraft server version 1.21.4" : "[Server thread/INFO]: Saving worlds, restarting");
    later(() => {
      setState(t.after);
      log(t.after === "ONLINE" ? "[Server thread/INFO]: Done (3.2s)! For help, type \"help\"" : "[Server thread/INFO]: Server stopped");
    });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(DEMO_ADDRESS);
    } catch {
      /* clipboard may be blocked; the address is still shown */
    }
    setCopied(true);
    later(() => setCopied(false));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!cmd.trim()) return;
    log(`> ${cmd.trim().slice(0, 200)}`, ...runDemoCommand(cmd, state, metrics).lines);
    setCmd("");
  };

  const simulateCrash = () => {
    const next = crashTransition(state);
    if (!next) return;
    setState(next);
    setCrashed(true);
    log(...DEMO_CRASH_LOG);
  };

  const applyFix = () => {
    const t = fixTransition();
    setCrashed(false);
    setState(t.during);
    log("[Demo] view-distance set to 8 in server.properties", "[Server thread/INFO]: Starting minecraft server version 1.21.4");
    later(() => {
      setState(t.after);
      log("[Server thread/INFO]: Done (3.1s)! For help, type \"help\"");
    });
  };

  const busy = isBusy(state);
  const powerBtn = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 lg:min-h-9";

  return (
    <>
      {/* Same compact 2-row grid as the real panel header (149px on a phone). */}
      <div data-testid="demo-panel-header" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 border-b border-line bg-canvas px-3 py-2 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:gap-x-4 lg:px-6 lg:py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface2 text-base font-semibold text-zinc-200 sm:flex lg:h-11 lg:w-11">D</span>
          <div className="min-w-0">
            <h1 className="display truncate text-base leading-tight lg:text-xl">Demo SMP</h1>
            <div className="flex items-center gap-1.5 text-xs text-zinc-400" aria-live="polite">
              <span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_DOT[state])} aria-hidden />
              <span className="font-medium text-zinc-200" data-testid="demo-status">{tr(`demo.status.${state}`)}</span>
              <span className="hidden sm:inline"><span className="text-zinc-400" aria-hidden>·</span> {tr("demo.hdr.meta")}</span>
            </div>
          </div>
        </div>
        <div className="col-span-2 flex min-w-0 items-center lg:order-last lg:col-span-1">
          <button type="button" onClick={copy} className="num inline-flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-line bg-surface2 px-2 text-[11px] text-zinc-200 lg:min-h-9 hover:bg-white/10 lg:w-auto lg:text-xs" aria-label={trv("demo.copy.label", { addr: DEMO_ADDRESS })} data-testid="demo-copy-ip">
            <span className="truncate" dir="ltr">{DEMO_ADDRESS}</span>
            {copied ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden /> : <Copy className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden />}
          </button>
          <span className="sr-only" role="status">{copied ? tr("demo.copied") : ""}</span>
        </div>
        <div className="col-span-2 grid grid-cols-3 gap-2 lg:col-span-1 lg:flex">
          <button className={cn(powerBtn, "btn-violet")} disabled={!powerTransition(state, "start")} onClick={() => power("start")}><Play className="h-4 w-4" aria-hidden /> {tr("demo.btn.start")}</button>
          <button className={cn(powerBtn, "border border-line bg-white/[0.06] text-white hover:bg-white/10")} disabled={!powerTransition(state, "restart")} onClick={() => power("restart")}><RotateCw className="h-4 w-4" aria-hidden /> {tr("demo.btn.restart")}</button>
          <button className={cn(powerBtn, "border border-line bg-transparent text-zinc-200 hover:bg-white/5")} disabled={!powerTransition(state, "stop")} onClick={() => power("stop")}><Square className="h-4 w-4" aria-hidden /> {tr("demo.btn.stop")}</button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-6xl px-3 py-4 sm:px-6">
        <div role="tablist" aria-label={tr("demo.tabs.label")} className="snap-tabs mb-4">
          {DEMO_TAB_IDS.map((id) => (
            <button key={id} type="button" role="tab" id={`demo-tab-${id}`} aria-selected={tab === id} aria-controls={`demo-panel-${id}`} onClick={() => setTab(id)} className="tab-pill min-h-11 whitespace-nowrap sm:min-h-10">{tr(`demo.tab.${id}`)}</button>
          ))}
        </div>

        <section id="demo-panel-power" role="tabpanel" aria-labelledby="demo-tab-power" hidden={tab !== "power"} className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Meter testId="demo-cpu" label={tr("demo.meter.cpu")} value={`${metrics.cpu}%`} pctValue={metrics.cpu} />
            <Meter testId="demo-ram" label={tr("demo.meter.ram")} value={`${(metrics.ramMb / 1024).toFixed(1)} / ${DEMO_RAM_MB / 1024} GB`} pctValue={pct(metrics.ramMb, DEMO_RAM_MB)} />
            <Meter testId="demo-tps" label={tr("demo.meter.tps")} value={metrics.tps.toFixed(1)} pctValue={pct(metrics.tps, 20)} />
            <Meter testId="demo-players" label={tr("demo.meter.players")} value={`${metrics.players} / 40`} pctValue={pct(metrics.players, 40)} />
          </div>
          <div className="card p-4 text-sm text-zinc-400">
            {busy ? tr("demo.pw.busy") : state === "ONLINE" ? trv("demo.pw.online", { host: DEMO_HOST }) : tr("demo.pw.offline")}
          </div>
        </section>

        <section id="demo-panel-console" role="tabpanel" aria-labelledby="demo-tab-console" hidden={tab !== "console"} className="space-y-4">
          <div className="card overflow-hidden">
            <div className="num h-64 overflow-y-auto bg-canvas/60 px-3 py-2 text-[12px] leading-relaxed text-zinc-400" dir="ltr" role="log" aria-label={tr("demo.con.output")} data-testid="demo-console">
              {lines.map((l, i) => <div key={i} className={cn("break-words", /ERROR|OutOfMemory/.test(l) && "text-red-300", /WARN/.test(l) && "text-amber-300", l.startsWith(">") && "text-ice")}>{l}</div>)}
              <div ref={logEnd} />
            </div>
            <form onSubmit={submit} className="flex gap-2 border-t border-line p-2">
              <input className="input num min-w-0 flex-1" dir="ltr" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="/help, /list, /tps, /say hello" aria-label={tr("demo.con.cmd")} maxLength={200} autoComplete="off" spellCheck={false} />
              <button type="submit" className="btn-primary btn-sm min-h-11 lg:min-h-9">{tr("demo.con.send")}</button>
            </form>
          </div>
          <DoctorSection lang={lang} live={{ state, crashed, onSimulate: simulateCrash, onFix: applyFix }} />
        </section>

        <section id="demo-panel-addons" role="tabpanel" aria-labelledby="demo-tab-addons" hidden={tab !== "addons"}><FilesTab lang={lang} /></section>
        <section id="demo-panel-packs" role="tabpanel" aria-labelledby="demo-tab-packs" hidden={tab !== "packs"}><PacksTab lang={lang} /></section>
        <section id="demo-panel-motd" role="tabpanel" aria-labelledby="demo-tab-motd" hidden={tab !== "motd"}><MotdTab lang={lang} /></section>
        <section id="demo-panel-tools" role="tabpanel" aria-labelledby="demo-tab-tools" hidden={tab !== "tools"}><ToolsTab lang={lang} /></section>
      </div>
    </>
  );
}

export function DemoPanel({ initialTab = "power", lang = "en" }: { initialTab?: DemoTabId; lang?: Lang }) {
  const tr = (k: string) => translate(lang, k);
  const [run, setRun] = useState(0);
  return (
    <div className="min-h-screen bg-canvas" dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} data-lang={lang} data-storefront>
      <div className="border-b border-indigo-300/25 bg-canvas/95 px-3 py-1.5 backdrop-blur sm:sticky sm:top-0 sm:z-50 sm:px-6 sm:py-2" data-testid="demo-banner">
        <div className="mx-auto flex max-w-6xl flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold leading-snug text-ice sm:text-sm">{tr("demo.banner")}</p>
            <p role="note" className="text-[11px] leading-snug text-zinc-300 sm:mt-0.5 sm:text-xs" data-testid="demo-banner-note">{tr("demo.banner.note")}</p>
          </div>
          <div className="flex min-w-0 gap-2 sm:shrink-0">
            {/* Remounting <Sim> throws away every piece of demo state (files, doctor, MOTD, converter, tab, console). */}
            <button type="button" onClick={() => setRun((n) => n + 1)} className="btn-ghost btn-sm min-h-11! flex-1 whitespace-nowrap sm:flex-none"><RefreshCw className="h-4 w-4" aria-hidden /> {tr("demo.reset")}</button>
            <Link href="/plans" className="btn-primary btn-sm min-h-11! min-w-0 flex-[2] px-2 text-center leading-tight sm:flex-none sm:whitespace-nowrap">{tr("demo.deploy")}</Link>
          </div>
        </div>
      </div>
      <Sim key={run} lang={lang} initialTab={initialTab} />
    </div>
  );
}
