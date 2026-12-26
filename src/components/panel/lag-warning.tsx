"use client";

import { AlertTriangle, Gauge, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/components/i18n-provider";
import { evaluateLagWarnings, parseDismissed, reconcileDismissed, serializeDismissed, visibleKinds, type LagKind, type LagLimits, type LagSample } from "@/lib/lag-warning";
import type { Telemetry } from "@/lib/provisioner/types";

const sameSet = <T,>(a: ReadonlySet<T>, b: ReadonlySet<T>) => a.size === b.size && [...a].every((x) => b.has(x));

function toSample(h: Telemetry): LagSample {
  return { at: h.at, status: h.status, tps: h.tps, cpuPercent: h.cpuPercent, memoryMb: h.memoryMb, diskMb: h.diskMb, players: h.players, uptimeSec: h.uptimeSec };
}

/**
 * Plain-language banner shown above the panel when the recent readings show lag: TPS under 17, RAM at 90% or more, CPU maxed
 * out or storage nearly full, each for at least 30 seconds. It clears with hysteresis (no flapping) and can be dismissed
 * for the browser session; a dismissed warning returns only after the problem has gone away and come back.
 */
export function LagWarning({ serverId, history, limits, onProfiler }: { serverId: string; history: Telemetry[]; limits: LagLimits /* memoised by the caller */; onProfiler?: () => void }) {
  const { t } = useT();
  const storeKey = `lag-warning-dismissed:${serverId}`;
  const [active, setActive] = useState<Set<LagKind>>(new Set());
  const [dismissed, setDismissed] = useState<Set<LagKind>>(new Set());
  // Refs hold what the effects need to compare against, so no effect reads a stale closure.
  const activeRef = useRef<Set<LagKind>>(new Set());
  const dismissedRef = useRef<Set<LagKind>>(new Set());

  const commitDismissed = (next: Set<LagKind>, persist: boolean) => {
    dismissedRef.current = next;
    setDismissed(next);
    if (!persist) return;
    try {
      sessionStorage.setItem(storeKey, serializeDismissed(next));
    } catch {
      /* storage unavailable: the dismissal just lasts until reload */
    }
  };

  // Another server (or first mount): start with nothing active and load that server's stored dismissals. Declared before the
  // evaluation effect so it runs first.
  useEffect(() => {
    activeRef.current = new Set();
    setActive(new Set());
    let stored = new Set<LagKind>();
    try {
      stored = parseDismissed(sessionStorage.getItem(storeKey));
    } catch {
      /* storage unavailable */
    }
    commitDismissed(stored, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeKey]);

  useEffect(() => {
    const prev = activeRef.current;
    const next = evaluateLagWarnings(history.map(toSample), limits, prev);
    if (sameSet(prev, next)) return;
    activeRef.current = next;
    setActive(next);
    const kept = reconcileDismissed(dismissedRef.current, prev, next);
    if (!sameSet(kept, dismissedRef.current)) commitDismissed(kept, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history, limits]);

  const visible = useMemo(() => visibleKinds(active, dismissed), [active, dismissed]);
  if (!visible.length) return null;
  const latest = history[history.length - 1];
  const vars: Record<LagKind, Record<string, string>> = {
    tps: { tps: latest?.tps != null ? latest.tps.toFixed(1) : "-" },
    ram: { pct: limits.ramMb > 0 && latest ? String(Math.round((latest.memoryMb / limits.ramMb) * 100)) : "-" },
    cpu: { pct: latest ? String(Math.round(latest.cpuPercent)) : "-" },
    disk: { pct: limits.diskMb && latest?.diskMb != null ? String(Math.round((latest.diskMb / limits.diskMb) * 100)) : "-" },
  };
  const dismiss = () => {
    commitDismissed(new Set([...dismissed, ...visible]), true);
  };

  return (
    <div role="status" data-testid="lag-warning" className="banner-in rounded-2xl border border-status-pending/40 bg-status-pending/10 p-4">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-status-pending" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-text-primary">{t("panel.lagwarn.title")}</div>
          <ul className="mt-1 space-y-1.5">
            {visible.map((k) => (
              <li key={k} data-testid={`lag-warning-${k}`}>
                <div className="text-sm font-medium text-status-pending">{t(`panel.lagwarn.${k}.t`, vars[k])}</div>
                <p className="text-sm text-text-secondary">{t(`panel.lagwarn.${k}.d`)}</p>
              </li>
            ))}
          </ul>
          {onProfiler && (
            <button type="button" className="btn-ghost btn-sm mt-3 min-h-11" onClick={onProfiler} data-testid="lag-warning-profiler">
              <Gauge className="h-3.5 w-3.5" /> {t("panel.lagwarn.open")}
            </button>
          )}
        </div>
        <button type="button" className="flex h-11 w-11 shrink-0 items-center justify-center rounded text-status-pending hover:text-text-primary" onClick={dismiss} aria-label={t("panel.lagwarn.dismiss")} data-testid="lag-warning-dismiss">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
