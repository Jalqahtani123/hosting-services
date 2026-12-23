"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LogLine, Telemetry } from "@/lib/provisioner/types";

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

/** Polls telemetry and keeps a rolling history for the charts. */
export function useTelemetry(serverId: string | null, intervalMs = 3000, keep = 40) {
  const [history, setHistory] = useState<Telemetry[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!serverId) return;
    setHistory([]);
    let alive = true;
    const tick = async () => {
      try {
        const res = await fetch(`/api/servers/${serverId}/telemetry`, { cache: "no-store" });
        const json = await res.json();
        if (!alive) return;
        if (!res.ok) setError(json.error ?? "Live stats unavailable");
        else {
          setError(null);
          setHistory((h) => [...h.slice(-(keep - 1)), sanitize(json as Telemetry)]);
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
  }, [serverId, intervalMs, keep]);
  return { history, latest: history[history.length - 1] ?? null, error };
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
