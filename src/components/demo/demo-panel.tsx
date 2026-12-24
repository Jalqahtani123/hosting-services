"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Info, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { AppScopeProvider } from "@/components/ui/app-scope";
import { SkipLink } from "@/components/skip-link";
import { ToolHeader } from "@/components/panel/tool-header";
import { TOOL_ICONS } from "@/components/panel/icons";
import {
  DEMO_ADDRESS,
  DEMO_CRASH_LOG,
  DEMO_TOOLS,
  TRANSITION_MS,
  crashTransition,
  fixTransition,
  pushPhase,
  runDemoCommand,
  sampleMetrics,
  sampleSeries,
  type DemoPhase,
  type DemoState,
  type DemoTabId,
} from "@/lib/demo-sim";
import { getNode, initialFs, opensInEditor, unmanagedJarKeys, withPluginJars, type DemoFs } from "@/lib/demo-fs";
import { buildSearchItems, type SearchItem } from "@/lib/demo-search";
import { resetDemoFiles, type DemoFile } from "@/lib/demo-files";
import { translate, type Lang } from "@/lib/i18n-dict";
import { DemoProvider } from "./demo-context";
import { DemoHeader, DemoPills, DemoRail, DemoSummary } from "./demo-chrome";
import { DemoChart } from "./demo-chart";
import { DoctorSection } from "./demo-doctor";
import { DemoFileManager, type FileNavRequest } from "./demo-file-manager";
import { DemoSearch } from "./demo-search";
import { PluginsTab } from "./demo-plugins-tab";
import { ReadOnlyTab } from "./demo-readonly-tab";
import { MotdTab, PacksTab, ToolsTab } from "./demo-tabs";

const BOOT_LINES = [
  "[12:00:01] [Server thread/INFO]: Done (3.2s)! For help, type \"help\"",
  "[12:00:14] [Server thread/INFO]: Steve joined the game",
  "[12:00:15] [Server thread/INFO]: Alex joined the game",
];
const MAX_LINES = 200;
const NOTICE_MS = 4000;

function Sim({ lang, initialTab, onReset }: { lang: Lang; initialTab: DemoTabId; onReset: () => void }) {
  const tr = useCallback((k: string, vars?: Record<string, string | number>) => translate(lang, k, vars), [lang]);
  const [tab, setTab] = useState<DemoTabId>(initialTab);
  const [state, setState] = useState<DemoState>("ONLINE");
  const [tick, setTick] = useState(0);
  const [phases, setPhases] = useState<readonly DemoPhase[]>([{ state: "ONLINE", from: 0 }]);
  const tickRef = useRef(0);
  const [lines, setLines] = useState<string[]>(BOOT_LINES);
  const [cmd, setCmd] = useState("");
  const [crashed, setCrashed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [files, setFiles] = useState<DemoFile[]>(resetDemoFiles);
  const [fs, setFs] = useState<DemoFs>(initialFs);
  const [notice, setNotice] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [fileNav, setFileNav] = useState<FileNavRequest | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logEnd = useRef<HTMLDivElement>(null);

  const metrics = sampleMetrics(state, tick);
  const series = useMemo(() => sampleSeries(phases, tick), [phases, tick]);

  useEffect(() => {
    const id = setInterval(() => {
      tickRef.current += 1;
      setTick(tickRef.current);
    }, 1500);
    const pending = timers.current;
    return () => {
      clearInterval(id);
      pending.forEach(clearTimeout);
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    };
  }, []);

  useEffect(() => {
    const el = logEnd.current?.parentElement;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  /** Every status change goes through here so the console chart knows when the server went down or came back. */
  const enter = useCallback((next: DemoState) => {
    setState(next);
    setPhases((p) => pushPhase(p, next, tickRef.current));
  }, []);
  const log = useCallback((...add: string[]) => setLines((l) => [...l, ...add].slice(-MAX_LINES)), []);
  const later = useCallback((fn: () => void) => {
    timers.current.push(setTimeout(fn, TRANSITION_MS));
  }, []);
  /** The one place every disabled action reports back: a short polite message, gone after a few seconds. */
  const sandbox = useCallback(() => {
    setNotice(translate(lang, "demo.sandbox.toast"));
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), NOTICE_MS);
  }, [lang]);
  const fsTaken = useMemo(() => unmanagedJarKeys(fs), [fs]);
  const searchItems = useMemo(() => {
    const tabs = DEMO_TOOLS.map((t) => ({ id: t.id, label: translate(lang, `demo.tab.${t.id}`), keywords: t.keywords }));
    const actions = [
      { action: "reset" as const, label: translate(lang, "demo.search.action.reset"), keywords: "restart clear fresh start over" },
      { action: "doctor" as const, label: translate(lang, "demo.search.action.doctor"), keywords: "crash diagnose fix error log" },
    ];
    return buildSearchItems(tabs, actions, withPluginJars(fs, files));
  }, [lang, fs, files]);
  const ctx = useMemo(() => ({ lang, tr, sandbox }), [lang, tr, sandbox]);

  /** Moves focus to a tab's panel after a menu / search pick (once the dialog has handed focus back), so keyboard and screen-reader users land on the content. */
  const focusPanel = (id: DemoTabId) => {
    timers.current.push(setTimeout(() => document.getElementById(`demo-panel-${id}`)?.focus({ preventScroll: true }), 80));
  };
  const pickFromMenu = (id: DemoTabId) => {
    setTab(id);
    focusPanel(id);
  };
  const selectResult = (item: SearchItem) => {
    setSearchOpen(false);
    const t = item.target;
    if (t.type === "tab") return pickFromMenu(t.tab as DemoTabId);
    if (t.type === "action") {
      if (t.action === "reset") return onReset();
      return pickFromMenu("console");
    }
    setTab("files");
    setFileNav((r) => ({ path: t.path, seq: (r?.seq ?? 0) + 1 }));
    // a text file opens in the editor dialog, which takes focus itself
    const node = getNode(withPluginJars(fs, files), t.path);
    if (!node || !opensInEditor(node)) focusPanel("files");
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

  /* The crash doctor's diagnosis simulation: the only thing that changes the status. It is not a power control. */
  const simulateCrash = () => {
    const next = crashTransition(state);
    if (!next) return;
    enter(next);
    setCrashed(true);
    log(...DEMO_CRASH_LOG);
  };

  const applyFix = () => {
    const t = fixTransition();
    setCrashed(false);
    enter(t.during);
    log("[Demo] view-distance set to 8 in server.properties", "[Server thread/INFO]: Starting minecraft server version 1.21.4");
    later(() => {
      enter(t.after);
      log("[Server thread/INFO]: Done (3.1s)! For help, type \"help\"");
    });
  };

  const panel = (id: DemoTabId) => {
    switch (id) {
      case "console":
        return (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-inset">
              <div className="num h-64 overflow-y-auto bg-bg-inset px-3 py-2 font-mono text-[12px] leading-relaxed text-text-secondary" dir="ltr" role="log" aria-label={tr("demo.con.output")} data-testid="demo-console">
                {lines.map((l, i) => <div key={i} className={cn("break-words", /ERROR|OutOfMemory/.test(l) && "text-status-offline", /WARN/.test(l) && "text-status-pending", l.startsWith(">") && "text-accent-primary")}>{l}</div>)}
                <div ref={logEnd} />
              </div>
              <form onSubmit={submit} className="flex gap-2 border-t border-border-subtle p-2">
                <input className="input num min-w-0 flex-1" dir="ltr" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="/help, /list, /tps, /say hello" aria-label={tr("demo.con.cmd")} maxLength={200} autoComplete="off" spellCheck={false} />
                <button type="submit" className="btn-primary btn-sm min-h-11 lg:min-h-9">{tr("demo.con.send")}</button>
              </form>
            </div>
            <DemoChart series={series} state={state} />
            <DoctorSection lang={lang} live={{ state, crashed, onSimulate: simulateCrash, onFix: applyFix }} />
          </div>
        );
      case "files":
        return <DemoFileManager jars={files} fs={fs} setFs={setFs} request={fileNav} />;
      case "plugins":
        return <PluginsTab lang={lang} files={files} setFiles={setFiles} fsTaken={fsTaken} />;
      case "resourcepack":
        return <PacksTab lang={lang} />;
      case "motd":
        return <MotdTab lang={lang} />;
      case "mctools":
        return <ToolsTab lang={lang} />;
      default:
        return <ReadOnlyTab tab={id} />;
    }
  };

  return (
    <DemoProvider value={ctx}>
      <div className="flex">
        <div className="sticky top-0 hidden h-screen shrink-0 lg:block"><DemoRail tab={tab} state={state} onPick={setTab} onSearch={() => setSearchOpen(true)} /></div>
        <div className="relative min-w-0 flex-1">
          <DemoHeader state={state} copied={copied} onCopy={copy} tab={tab} onPick={pickFromMenu} onReset={onReset} onSearch={() => setSearchOpen(true)} />
          <DemoSummary state={state} metrics={metrics} />
          <DemoPills tab={tab} onPick={setTab} />
          <div className="space-y-4 p-3 sm:p-4 lg:p-6">
            <main id="main" tabIndex={-1} className="min-w-0 scroll-mt-40 space-y-5 focus:outline-none! lg:scroll-mt-24">
              {DEMO_TOOLS.map((t) => {
                const Icon = TOOL_ICONS[t.icon];
                return (
                  <section key={t.id} id={`demo-panel-${t.id}`} role="tabpanel" aria-labelledby={`demo-tab-${t.id}`} hidden={tab !== t.id} tabIndex={-1} className="tab-pane min-w-0 space-y-5 outline-none" data-testid={tab === t.id ? "tab-pane" : undefined}>
                    <ToolHeader icon={<Icon className="h-5 w-5" aria-hidden />} title={tr(`demo.tab.${t.id}`)}>{tr(`demo.d.${t.id}`)}</ToolHeader>
                    {panel(t.id as DemoTabId)}
                  </section>
                );
              })}
            </main>
          </div>
        </div>
      </div>
      <DemoSearch open={searchOpen} onOpen={() => setSearchOpen(true)} onClose={() => setSearchOpen(false)} items={searchItems} onSelect={selectResult} />
      <p className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-3" role="status" aria-live="polite" data-testid="demo-sandbox-toast">
        {notice && <span className="pointer-events-auto flex max-w-md items-center gap-2 rounded-xl border border-border-strong bg-bg-elevated px-4 py-2.5 text-sm text-text-primary"><Info className="h-4 w-4 shrink-0 text-accent-primary" aria-hidden /> {notice}</span>}
      </p>
    </DemoProvider>
  );
}

export function DemoPanel({ initialTab = "console", lang = "en" }: { initialTab?: DemoTabId; lang?: Lang }) {
  const tr = (k: string) => translate(lang, k);
  const [run, setRun] = useState(0);
  return (
    <AppScopeProvider>
      <div className="min-h-screen bg-bg-canvas text-text-primary" dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} data-lang={lang} data-app="">
        <SkipLink label={tr("nav.skip")} />
        <div className="border-b border-border-subtle bg-bg-surface px-3 py-1.5 sm:px-6 sm:py-2" data-testid="demo-banner">
          <div className="mx-auto flex max-w-6xl flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold leading-snug text-accent-primary sm:text-sm">{tr("demo.banner")}</p>
              <p role="note" className="text-[11px] leading-snug text-text-secondary sm:mt-0.5 sm:text-xs" data-testid="demo-banner-note">{tr("demo.banner.note")}</p>
            </div>
            <div className="flex min-w-0 gap-2 sm:shrink-0">
              {/* Remounting <Sim> throws away every piece of demo state (files, jars, doctor, MOTD, converter, tab, console). */}
              <button type="button" onClick={() => setRun((n) => n + 1)} className="btn-ghost btn-sm min-h-11! flex-1 whitespace-nowrap sm:flex-none"><RefreshCw className="h-4 w-4" aria-hidden /> {tr("demo.reset")}</button>
              <Link href="/plans" className="btn-primary btn-sm min-h-11! min-w-0 flex-[2] px-2 text-center leading-tight sm:flex-none sm:whitespace-nowrap">{tr("demo.deploy")}</Link>
            </div>
          </div>
        </div>
        <Sim key={run} lang={lang} initialTab={initialTab} onReset={() => setRun((n) => n + 1)} />
      </div>
    </AppScopeProvider>
  );
}
