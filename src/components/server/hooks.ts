"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LogLine, Telemetry } from "@/lib/provisioner/types";
import { createPoller } from "@/lib/telemetry-poller";
import { appendSample, type HistoryRange, type HistoryResponse } from "@/lib/graph-math";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Coerces a telemetry sample so a partial reading from a backend can never break the charts. */
function sanitize(t: Telemetry): Telemetry {
  return {
    ...t,
    cpuPercent: num(t.cpuPercent),
    memoryMb: num(t.memoryMb),
    memoryLimitMb: num(t.memoryLimitMb),
    tps: typeof t.tps === "number" && Number.isFinite(t.tps) ? t.tps : null,
    players: num(t.players),
    maxPlayers: num(t.maxPlayers),
    playerNames: Array.isArray(t.playerNames) ? t.playerNames.filter((n) => typeof n === "string") : [],
    uptimeSec: num(t.uptimeSec),
    diskMb: typeof t.diskMb === "number" && Number.isFinite(t.diskMb) ? t.diskMb : null,
    netRxBytes: typeof t.netRxBytes === "number" ? t.netRxBytes : null,
    netTxBytes: typeof t.netTxBytes === "number" ? t.netTxBytes : null,
  };
}

const NO_SAMPLES: Telemetry[] = [];

/** Samples kept in the browser: 200 at 3 s is the last 10 minutes. */
export const LIVE_KEEP = 200;

/**
 * Polls telemetry and keeps a rolling window for the charts. One request at a time, paused while the tab is hidden
 * (with an immediate refresh on return), and slower after failures (3 s, 6 s, 12 s ... up to 30 s).
 */
export function useTelemetry(serverId: string | null, intervalMs = 3000, keep = LIVE_KEEP) {
  const [state, setState] = useState<{ id: string | null; list: Telemetry[] }>({ id: null, list: [] });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!serverId) return;
    setState({ id: serverId, list: [] });
    const poller = createPoller({
      baseMs: intervalMs,
      isHidden: () => document.hidden,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      run: async () => {
        try {
          const res = await fetch(`/api/servers/${serverId}/telemetry`, { cache: "no-store" });
          const json = await res.json();
          if (!poller.isAlive()) return true;
          if (!res.ok) {
            setError(json.error ?? "Live stats unavailable");
            return false;
          }
          setError(null);
          setState((s) => (s.id === serverId ? { id: serverId, list: appendSample(s.list, sanitize(json as Telemetry), keep) } : s));
          return true;
        } catch {
          if (poller.isAlive()) setError("Connection lost, retrying…");
          return false;
        }
      },
    });
    const onVisibility = () => poller.onVisibilityChange();
    document.addEventListener("visibilitychange", onVisibility);
    void poller.start();
    return () => {
      poller.stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [serverId, intervalMs, keep]);
  // Readings of another server (the render right after navigating between servers) are never shown for this one.
  const history = state.id === serverId ? state.list : NO_SAMPLES;
  return { history, latest: history[history.length - 1] ?? null, error };
}

/**
 * Loads the server-side history for a range (5m / 1h / 24h) every 30 s while the tab is visible, waiting longer after failures.
 * A failed refresh keeps the data already on screen and only raises `error`. Pass null for no fetching (Live view).
 */
export function useHistory(serverId: string | null, range: HistoryRange | null) {
  const [data, setData] = useState<{ key: string; res: HistoryResponse } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const key = serverId && range ? `${serverId}:${range}` : null;
  useEffect(() => {
    if (!serverId || !range) return;
    const mine = `${serverId}:${range}`;
    const poller = createPoller({
      baseMs: 30_000,
      capMs: 240_000,
      isHidden: () => document.hidden,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      run: async () => {
        try {
          const res = await fetch(`/api/servers/${serverId}/telemetry/history?range=${range}`, { cache: "no-store" });
          const json = await res.json();
          if (!poller.isAlive()) return true;
          if (!res.ok) {
            setFailed(mine);
            return false;
          }
          setFailed(null);
          setData({ key: mine, res: json as HistoryResponse });
          return true;
        } catch {
          if (poller.isAlive()) setFailed(mine);
          return false;
        }
      },
    });
    const onVisibility = () => poller.onVisibilityChange();
    document.addEventListener("visibilitychange", onVisibility);
    void poller.start();
    return () => {
      poller.stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [serverId, range]);
  return { data: data && data.key === key ? data.res : null, error: failed !== null && failed === key };
}

/** Polls the console log stream (incremental via `since`) and sends commands. */
export function useConsole(serverId: string | null, intervalMs = 1500, max = 400) {
  const [lines, setLines] = useState<LogLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  const since = useRef(0);
  useEffect(() => {
    if (!serverId) return;
    setLines([]);
    since.current = 0;
    let alive = true;
    const tick = async () => {
      try {
        const res = await fetch(`/api/servers/${serverId}/console?since=${since.current}`, { cache: "no-store" });
        const json = await res.json();
        if (!alive) return;
        if (!res.ok) return setError(json.error ?? "Console unavailable");
        setError(null);
        const incoming = (json.lines ?? []) as LogLine[];
        if (incoming.length) {
          since.current = incoming[incoming.length - 1].ts;
          setLines((l) => [...l, ...incoming].slice(-max));
        }
      } catch {
        if (alive) setError("Connection lost, retrying…");
      }
    };
    void tick();
    const t = setInterval(tick, intervalMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [serverId, intervalMs, max]);

  const send = useCallback(
    async (command: string) => {
      if (!serverId) return { ok: false, error: "No server" };
      const res = await fetch(`/api/servers/${serverId}/console`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command }),
      });
      const json = await res.json().catch(() => ({}));
      return res.ok ? { ok: true } : { ok: false, error: (json as { error?: string }).error ?? "Command failed" };
    },
    [serverId],
  );
  return { lines, error, send };
}

export const LEVEL_CLASS: Record<string, string> = {
  info: "text-text-secondary",
  warn: "text-status-pending",
  error: "text-status-offline",
  cmd: "text-text-secondary",
  chat: "text-text-primary",
  system: "text-text-secondary",
};

/** KB/s between two cumulative network samples. */
export function netRate(prev: Telemetry | undefined, cur: Telemetry | undefined): number {
  if (!prev || !cur || prev.netRxBytes == null || cur.netRxBytes == null || cur.at <= prev.at) return 0;
  const bytes = cur.netRxBytes - prev.netRxBytes + ((cur.netTxBytes ?? 0) - (prev.netTxBytes ?? 0));
  return Math.max(0, bytes / 1024 / ((cur.at - prev.at) / 1000));
}
