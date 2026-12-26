import { LAG_THRESHOLDS } from "./lag";

/** Decides when the panel should warn about lag: sustained breaches with hysteresis (pure, unit-tested). */

export type LagKind = "tps" | "ram" | "cpu" | "disk";
export type LagSample = { at: number; status: string; tps: number | null; cpuPercent: number; memoryMb: number; diskMb: number | null; players: number; uptimeSec: number };
export type LagLimits = { cpuCores: number; ramMb: number; diskMb: number | null };

/** A breach must hold for this long before the warning shows... */
export const SUSTAIN_MS = 30_000;
/** ...measured on samples at least this far apart end to end (the browser polls every 3 s). */
const MIN_SPAN_MS = SUSTAIN_MS - 4_000;
/** Start-up is always heavy; ignore the first two minutes after a start. */
export const STARTUP_GRACE_SEC = 120;
/** The newest reading of a metric must be this close to the newest sample, or the metric counts as not reported. */
export const STALE_READING_MS = 6_000;

/** A warning clears only once every reading in the window is back past these (gap = no flapping around the trigger). */
export const CLEAR = { tps: 18.5, ramPct: 85, cpuFraction: 0.8, diskPct: 92 } as const;

export const LAG_KINDS: readonly LagKind[] = ["tps", "ram", "cpu", "disk"];

type Reading = { breach: boolean; ok: boolean };

function reading(kind: LagKind, s: LagSample, lim: LagLimits): Reading | null {
  switch (kind) {
    case "tps":
      return s.tps === null ? null : { breach: s.tps < LAG_THRESHOLDS.tpsBad, ok: s.tps >= CLEAR.tps };
    case "ram": {
      if (lim.ramMb <= 0) return null;
      // Java reserves its heap up front, so an idle server with healthy TPS reads high without being in trouble (see lag.ts).
      if (s.players === 0 && (s.tps === null || s.tps >= LAG_THRESHOLDS.tpsGood)) return { breach: false, ok: true };
      const pct = (s.memoryMb / lim.ramMb) * 100;
      return { breach: pct >= LAG_THRESHOLDS.ramBadPct, ok: pct < CLEAR.ramPct };
    }
    case "cpu": {
      const max = Math.max(1, lim.cpuCores) * 100;
      return { breach: s.cpuPercent > max * LAG_THRESHOLDS.cpuBadFraction, ok: s.cpuPercent <= max * CLEAR.cpuFraction };
    }
    case "disk": {
      if (s.diskMb === null || !lim.diskMb || lim.diskMb <= 0) return null;
      const pct = (s.diskMb / lim.diskMb) * 100;
      return { breach: pct >= LAG_THRESHOLDS.diskBadPct, ok: pct < CLEAR.diskPct };
    }
  }
}

/**
 * Which warnings are active for the newest samples. A kind turns on when every reading in the last 30 s breaches its
 * threshold, and turns off only when every reading in that window is past the (looser) clear level. Too little data to
 * judge keeps the current state. Nothing is active unless the newest sample is from a running server.
 */
export function evaluateLagWarnings(samples: readonly LagSample[], limits: LagLimits, active: ReadonlySet<LagKind> = new Set()): Set<LagKind> {
  const out = new Set<LagKind>();
  const latest = samples[samples.length - 1];
  if (!latest || latest.status !== "RUNNING") return out;
  const usable = samples.filter((s) => s.status === "RUNNING" && s.uptimeSec >= STARTUP_GRACE_SEC);
  for (const kind of LAG_KINDS) {
    const rs: { at: number; r: Reading }[] = [];
    for (const s of usable) {
      const r = reading(kind, s, limits);
      if (r) rs.push({ at: s.at, r });
    }
    const end = rs[rs.length - 1];
    // A reading older than the newest sample (TPS stopped being reported, say) is stale: no data, so nothing stays on.
    if (!end || latest.at - end.at > STALE_READING_MS) continue;
    const win = rs.filter((x) => x.at >= end.at - SUSTAIN_MS);
    const spanOk = win[win.length - 1].at - win[0].at >= MIN_SPAN_MS;
    const was = active.has(kind);
    if (!spanOk) {
      if (was) out.add(kind);
      continue;
    }
    if (was ? !win.every((x) => x.r.ok) : win.every((x) => x.r.breach)) out.add(kind);
  }
  return out;
}

/**
 * Dismissals after the active set changed from `prevActive` to `nextActive` on the same server. Only a kind that was active
 * in this session of the page and has now cleared loses its dismissal (so it can show again next time). Dismissals read
 * from storage on mount, or kinds that were never seen active here, are never dropped: right after load there is no
 * judgement yet, and the active set is still empty.
 */
export function reconcileDismissed(dismissed: ReadonlySet<LagKind>, prevActive: ReadonlySet<LagKind>, nextActive: ReadonlySet<LagKind>): Set<LagKind> {
  return new Set([...dismissed].filter((k) => !(prevActive.has(k) && !nextActive.has(k))));
}

/** Kinds the banner shows: active and not dismissed. */
export function visibleKinds(active: ReadonlySet<LagKind>, dismissed: ReadonlySet<LagKind>): LagKind[] {
  return LAG_KINDS.filter((k) => active.has(k) && !dismissed.has(k));
}

/** Reads the per-session dismissals back from storage text, ignoring anything that is not a known kind. */
export function parseDismissed(raw: string | null): Set<LagKind> {
  try {
    const v = JSON.parse(raw ?? "[]") as unknown;
    return new Set(Array.isArray(v) ? v.filter((k): k is LagKind => LAG_KINDS.includes(k as LagKind)) : []);
  } catch {
    return new Set();
  }
}

export const serializeDismissed = (d: ReadonlySet<LagKind>): string => JSON.stringify([...d]);
