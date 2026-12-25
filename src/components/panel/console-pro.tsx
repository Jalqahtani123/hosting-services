"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, Clock, Download, Filter, Maximize2, Minimize2, Pause, Play, Search, Send, Stethoscope, Terminal, Trash2, Zap } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { isSystemNoise } from "@/lib/console-filter";
import { groupLines, LINE_PREFIX as PREFIX } from "@/lib/console-groups";
import { CONSOLE_FILTERS, QUICK_COMMANDS, completePlayer, filterCounts, matchesFilter, type ConsoleFilter } from "@/lib/console-filter";
import { LEVEL_CLASS, useConsole } from "../server/hooks";
import { VirtualList, type VirtualListHandle } from "@/components/ui/virtual-list";
import { DiagnoseCard } from "./diagnose-card";
import type { ToolId } from "./tools";

const groupKey = (g: { key: string }) => g.key;


function hhmmss(ts: number) {
  return new Date(ts + 3 * 3600_000).toISOString().slice(11, 19);
}

function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-status-pending/30 text-status-pending">{text.slice(i, i + q.length)}</mark>
      <Highlight text={text.slice(i + q.length)} q={q} />
    </>
  );
}

export function ConsolePro({ serverId, canSend, tps, running, playerNames = [], onTool, locks, isProxy = false }: { serverId: string; canSend: boolean; tps: number | null; running: boolean; playerNames?: string[]; onTool: (tool: ToolId) => void; locks?: Partial<Record<ToolId, string | null>>; isProxy?: boolean }) {
  const { lines, error, send } = useConsole(serverId, 1500, 10_000);
  const toast = useToast();
  const [mode, setMode] = useState<"terminal" | "lite">("lite");
  const [filter, setFilter] = useState<ConsoleFilter>("all");
  const tab = useRef<{ original: string; applied: string; n: number } | null>(null);
  const [showTime, setShowTime] = useState(false);
  const [showFilters, setShowFilters] = useState(true);
  const [query, setQuery] = useState("");
  const [cleared, setCleared] = useState(0);
  const [rawSystem, setRawSystem] = useState(false);
  const [follow, setFollow] = useState(true);
  // Pause keeps the view where it is while new lines still arrive; stopLen remembers how many lines there were when following stopped.
  const [paused, setPaused] = useState(false);
  const [stopLen, setStopLen] = useState<number | null>(null);
  const [diagOpen, setDiagOpen] = useState(false);
  const [full, setFull] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [cmd, setCmd] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [hIndex, setHIndex] = useState(-1);
  const list = useRef<VirtualListHandle>(null);
  const input = useRef<HTMLInputElement>(null);

  const groups = useMemo(() => groupLines(lines.filter((l) => l.ts > cleared && (rawSystem || !isSystemNoise(l.text)))), [lines, cleared, rawSystem]);
  const oomSeen = useMemo(() => lines.some((l) => l.ts > cleared && /OutOfMemoryError/.test(l.text)), [lines, cleared]);
  const counts = useMemo(() => filterCounts(groups), [groups]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groups.filter(
      (g) => matchesFilter(g, filter) && (!q || g.head.text.toLowerCase().includes(q) || g.rest.some((r) => r.text.toLowerCase().includes(q))),
    );
  }, [groups, filter, query]);

  const following = follow && !paused;
  const diagLines = useMemo(() => (diagOpen ? lines.filter((l) => l.ts > cleared).map((l) => l.text) : []), [diagOpen, lines, cleared]);

  useEffect(() => {
    if (!following) return;
    list.current?.scrollToBottom();
    // second pass after rows are measured
    const id = requestAnimationFrame(() => list.current?.scrollToBottom());
    return () => cancelAnimationFrame(id);
  }, [visible, following]);

  function resume() {
    setPaused(false);
    setFollow(true);
    setStopLen(null);
  }

  function togglePause() {
    if (paused) return resume();
    setPaused(true);
    setStopLen((n) => n ?? visible.length);
  }

  async function submit(command: string) {
    const c = command.trim();
    if (!c || isProxy) return;
    const r = await send(c);
    if (!r.ok) toast("error", r.error ?? "Command failed");
    setHistory((h) => [c, ...h.filter((x) => x !== c)].slice(0, 50));
    setHIndex(-1);
    setCmd("");
  }

  function download() {
    const text = visible.flatMap((g) => [g.head, ...g.rest]).map((l) => (showTime ? `${hhmmss(l.ts)} ${l.text}` : l.text)).join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `console-${new Date().toISOString().slice(0, 19)}.log` });
    a.click();
    URL.revokeObjectURL(url);
  }

  const iconBtn = "inline-flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary transition hover:bg-bg-elevated hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-primary sm:h-8 sm:w-8";
  return (
    <div className={cn("flex flex-col overflow-hidden rounded-2xl border border-border-subtle bg-bg-inset", full && "fixed inset-3 z-50 shadow-2xl")}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b border-border-subtle px-3 py-2.5 sm:px-4">
        <span className="font-mono text-xs font-semibold tracking-wider text-text-primary">&gt;_ LIVE CONSOLE</span>
        <span className={cn("badge border", running ? "border-status-online/30 bg-status-online/10 text-status-online" : "border-border-subtle bg-text-muted/10 text-text-secondary")}>
          <span className={"h-1.5 w-1.5 rounded-full bg-current"} /> {running ? "Live" : "Offline"}
        </span>
        <span className="badge border border-border-subtle bg-bg-elevated tabular-nums text-text-primary" title="Ticks per second, 20 is perfect, below 15 players feel lag">
          <Zap className="h-3 w-3 text-status-pending" /> TPS: {tps != null ? tps.toFixed(1) : "--"}
        </span>
        <div className="flex w-full flex-wrap items-center justify-between gap-1 sm:ms-auto sm:w-auto sm:justify-end">
          <button
            className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition hover:bg-bg-elevated hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-primary sm:min-h-8", diagOpen ? "bg-bg-elevated text-accent-primary" : "text-text-secondary")}
            onClick={() => setDiagOpen((v) => !v)}
            aria-pressed={diagOpen}
            data-testid="console-diagnose"
            title="Read the recent output and explain what is wrong"
          >
            <Stethoscope className="h-4 w-4" /> Diagnose log
          </button>
          <div className="me-1 inline-flex rounded-lg border border-border-subtle bg-bg-inset shadow-[inset_0_1px_0_var(--glass-highlight)] p-0.5 text-xs">
            {(["terminal", "lite"] as const).map((m) => (
              <button key={m} onClick={() => setMode(m)} className={cn("min-h-11 sm:min-h-8 rounded-md px-3 py-1 font-medium transition", mode === m ? "bg-bg-elevated text-text-primary" : "text-text-secondary hover:text-text-primary")} title={m === "lite" ? "Clean view: hides timestamps and folds stack traces" : "Raw server output"} aria-pressed={mode === m}>
                {m === "lite" ? "Lite" : "Terminal"}
              </button>
            ))}
          </div>
          <button className={cn(iconBtn, showFilters && "text-accent-primary")} onClick={() => setShowFilters((v) => !v)} title="Search & filters" aria-label="Search & filters"><Filter className="h-4 w-4" /></button>
          <button className={cn(iconBtn, paused && "text-status-pending")} onClick={togglePause} aria-pressed={paused} aria-label="Pause auto-scroll" data-testid="console-pause" title={paused ? "Resume auto-scroll" : "Pause auto-scroll, new lines keep arriving"}>{paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}</button>
          <button className={cn(iconBtn, rawSystem && "text-accent-primary")} onClick={() => setRawSystem((v) => !v)} aria-pressed={rawSystem} aria-label="Raw system logs" data-testid="console-raw-toggle" title={rawSystem ? "Hide raw system logs" : "Show raw system logs"}><Terminal className="h-4 w-4" /></button>
          <button className={iconBtn} onClick={download} title="Download visible log" aria-label="Download visible log"><Download className="h-4 w-4" /></button>
          <button className={iconBtn} onClick={() => setCleared(lines[lines.length - 1]?.ts ?? Date.now())} title="Clear the view (the log file is kept)" aria-label="Clear the view"><Trash2 className="h-4 w-4" /></button>
          <button className={iconBtn} onClick={() => setFull((f) => !f)} title={full ? "Exit full screen" : "Full screen"} aria-label={full ? "Exit full screen" : "Full screen"}>{full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</button>
        </div>
      </div>
      {diagOpen && <DiagnoseCard serverId={serverId} lines={diagLines} locks={locks} onTool={onTool} onClose={() => setDiagOpen(false)} />}
      {oomSeen && !diagOpen && (
        <div role="status" className="banner-in border-b border-status-pending/30 bg-status-pending/10 px-4 py-2 text-xs text-status-pending">
          ⚠️ Out of memory detected. Java ran out of RAM. The watchdog restarts the server automatically; see the Lag Profiler for ways to prevent it.
        </div>
      )}
      {showFilters && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle px-3 py-2.5 sm:px-4">
          <div className="relative w-full sm:min-w-48 sm:flex-1">
            <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-text-secondary" />
            <input className="input !py-1.5 ps-9 text-sm" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search console output…" aria-label="Search console output" />
          </div>
          {CONSOLE_FILTERS.map(({ id, label }) => (
            <button key={id} data-testid={`console-filter-${id}`} aria-pressed={filter === id} onClick={() => setFilter(id)} className={cn("min-h-8 coarse:min-h-11 coarse:min-w-11 rounded-lg border px-2.5 py-1 text-xs", filter === id ? "border-accent-primary/50 bg-bg-elevated text-text-primary" : "border-border-subtle text-text-secondary hover:text-text-primary")}>
              {label}{" "}
              {id !== "all" && counts[id] > 0 && (
                <span className={cn("ms-1 rounded px-1 tabular-nums", id === "errors" ? "bg-status-offline/20 text-status-offline" : id === "warnings" ? "bg-status-pending/20 text-status-pending" : "bg-bg-elevated text-text-secondary")}>{counts[id]}</span>
              )}
            </button>
          ))}
          <button onClick={() => setShowTime((v) => !v)} className={cn("inline-flex min-h-11 sm:min-h-8 items-center gap-1 rounded-lg border px-2.5 py-1 text-xs", showTime ? "border-accent-primary/50 bg-bg-elevated text-text-primary" : "border-border-subtle text-text-secondary")} title="Show the time of each line (Qatar time)">
            <Clock className="h-3 w-3" /> Time
          </button>
        </div>
      )}
      <div className={cn("relative", full && "flex min-h-0 flex-1 flex-col")}>
        <VirtualList
          ref={list}
          testId="console-output"
          items={visible}
          getKey={groupKey}
          estimate={20}
          onScroll={(e) => {
            const el = e.currentTarget;
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            if (!paused) setFollow(atBottom);
            setStopLen((n) => (atBottom && !paused ? null : (n ?? visible.length)));
          }}
          className={cn("overflow-y-auto px-4 py-3 font-mono text-xs leading-relaxed scrollbar-thin", full ? "flex-1" : "h-[26rem]", mode === "terminal" ? "bg-bg-inset" : "bg-bg-surface")}
          onClick={() => input.current?.focus()}
          empty={
            error ? <div className="text-status-offline">[panel] {error}</div> : <div className="text-text-secondary">{lines.length ? "No lines match your search or filter." : "No output yet, start the server to see its console here."}</div>
          }
          render={(g) => {
            const lite = mode === "lite";
            const head = lite ? g.head.text.replace(PREFIX, "") : g.head.text;
            const expanded = !lite || open.has(g.key);
            return (
              <div className={cn(lite && g.level === "error" && "border-s-2 border-status-offline/60 ps-2", lite && g.level === "warn" && "border-s-2 border-status-pending/60 ps-2")}>
                <div className={cn("whitespace-pre-wrap break-all", LEVEL_CLASS[g.head.level])}>
                  {showTime && <span className="me-2 text-text-secondary">{hhmmss(g.head.ts)}</span>}
                  <Highlight text={head} q={query} />
                </div>
                {g.rest.length > 0 &&
                  (expanded ? (
                    g.rest.map((r, i) => (
                      <div key={i} className={cn("whitespace-pre-wrap break-all ps-4", r.level === "error" ? "text-status-offline" : "text-text-secondary")}>
                        <Highlight text={r.text} q={query} />
                      </div>
                    ))
                  ) : (
                    <button className="ps-4 text-text-secondary hover:text-text-primary" onClick={(e) => { e.stopPropagation(); setOpen((s) => new Set(s).add(g.key)); }}>
                      ▸ {g.rest.length} stack-trace line{g.rest.length > 1 ? "s" : ""} hidden, click to show
                    </button>
                  ))}
              </div>
            );
          }}
        />
        {stopLen !== null && (
          <button
            className="absolute bottom-3 left-1/2 z-10 inline-flex min-h-11 -translate-x-1/2 items-center gap-1.5 rounded-full border border-border-subtle bg-bg-elevated px-4 text-xs font-medium text-text-primary shadow-lg hover:bg-bg-elevated sm:min-h-8 sm:px-3"
            onClick={() => {
              resume();
              list.current?.scrollToBottom();
            }}
            data-testid="console-jump-latest"
          >
            <ArrowDownToLine className="h-3.5 w-3.5" /> Jump to latest{visible.length > stopLen ? ` · ${visible.length - stopLen} new` : ""}
          </button>
        )}
      </div>
      {error && visible.length > 0 && <div className="border-t border-border-subtle px-4 py-1 font-mono text-xs text-status-offline">[panel] {error}</div>}
      {canSend && (
        <div className="space-y-2.5 border-t border-border-subtle px-3 py-3 sm:px-4">
          {isProxy ? (
            <p className="text-xs text-status-pending" data-testid="console-proxy-note">Proxies do not accept remote console commands: use the Proxy tool and restart.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="me-1 text-[10px] font-semibold uppercase tracking-wider text-text-secondary">⚡ Quick</span>
              {QUICK_COMMANDS.map((q) => (
                <button
                  key={q.label}
                  className="min-h-8 coarse:min-h-11 coarse:min-w-11 rounded-lg border border-border-subtle bg-bg-elevated px-2.5 py-1 font-mono text-xs text-text-primary transition hover:border-border-strong hover:text-text-primary"
                  onClick={() => {
                    if (q.arg) {
                      setCmd(q.cmd);
                      input.current?.focus();
                    } else void submit(q.cmd);
                  }}
                >
                  {q.label}
                </button>
              ))}
            </div>
          )}
          <form
            className="flex items-stretch gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(cmd);
            }}
          >
            <span className="flex items-center font-mono text-accent-primary">&gt;</span>
            <input
              ref={input}
              disabled={isProxy}
              className="input min-w-0 flex-1 font-mono"
              value={cmd}
              onChange={(e) => setCmd(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Tab" && !e.shiftKey && cmd.trim()) {
                  // complete the last word with an online player name; pressing Tab again cycles through the matches
                  const cont = tab.current && cmd === tab.current.applied;
                  const source = cont ? tab.current!.original : cmd;
                  const n = cont ? tab.current!.n + 1 : 0;
                  const res = completePlayer(source, playerNames, n);
                  if (res) {
                    e.preventDefault();
                    tab.current = { original: source, applied: res.value, n };
                    setCmd(res.value);
                  }
                  return;
                }
                if (e.key === "ArrowUp" && history.length) {
                  e.preventDefault();
                  const i = Math.min(history.length - 1, hIndex + 1);
                  setHIndex(i);
                  setCmd(history[i]);
                } else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  const i = hIndex - 1;
                  setHIndex(Math.max(-1, i));
                  setCmd(i >= 0 ? history[i] : "");
                }
              }}
              placeholder={isProxy ? "Proxies do not accept console commands" : running ? "Type a command, e.g. say Hello everyone (↑ history, Tab names)" : "Start the server to send commands"}
              aria-label="Console command"
              autoComplete="off"
            />
            <button className="btn-primary" aria-label="Send command" disabled={isProxy}><Send className="h-4 w-4" /></button>
          </form>
        </div>
      )}
    </div>
  );
}
