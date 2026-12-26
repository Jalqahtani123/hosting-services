/** Pure helpers for the live resource graphs: ranges, scales, readouts, axis labels and keyboard cursor maths (unit-tested). */

export type HistoryRange = "5m" | "1h" | "24h";
export type GraphRange = "live" | HistoryRange;
export const GRAPH_RANGES: readonly GraphRange[] = ["live", "5m", "1h", "24h"];
export const HISTORY_RANGE_MS: Record<HistoryRange, number> = { "5m": 5 * 60_000, "1h": 60 * 60_000, "24h": 24 * 60 * 60_000 };
/** The Live view shows the last two minutes of the browser's own 3 s samples. */
export const LIVE_SPAN_MS = 120_000;
export const RANGE_SPAN_MS: Record<GraphRange, number> = { live: LIVE_SPAN_MS, ...HISTORY_RANGE_MS };
/** The history route never returns more points than this. */
export const MAX_HISTORY_POINTS = 240;

/** Parses `?range=`; anything but 5m, 1h or 24h is rejected (null). */
export function parseHistoryRange(v: string | null | undefined): HistoryRange | null {
  return v === "5m" || v === "1h" || v === "24h" ? v : null;
}

export type HistoryPoint = {
  t: number;
  cpu: number;
  memMb: number;
  diskMb: number | null;
  tps: number | null;
  /** lowest TPS inside this point's bucket, so a short dip survives downsampling */
  tpsMin: number | null;
  players: number;
  netKBps: number;
};

export type Summary = { min: number; max: number; avg: number; current: number };
export type HistorySummary = {
  cpu: Summary | null;
  memMb: Summary | null;
  diskMb: Summary | null;
  tps: Summary | null;
  players: Summary | null;
  netKBps: Summary | null;
};
export type HistoryResponse = {
  range: HistoryRange;
  from: number;
  to: number;
  /** when the oldest sample still held was taken: history starts there, not at the server's creation */
  oldestAt: number | null;
  sampleCount: number;
  memLimitMb: number | null;
  points: HistoryPoint[];
  summary: HistorySummary;
};

/** min / avg / max / current over the readings that exist (nulls skipped); null when there are none. */
export function summarize(values: readonly (number | null | undefined)[]): Summary | null {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let n = 0;
  let current = 0;
  for (const v of values) {
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    n++;
    current = v;
  }
  return n ? { min, max, avg: sum / n, current } : null;
}

export type MetricKind = "cpu" | "ram" | "disk" | "tps" | "players" | "net";
export type ScaleLimits = { cpuCores: number; ramMb: number | null; diskMb: number | null; maxPlayers: number };

/** Rounds up to 1, 2 or 5 times a power of ten. */
export function niceMax(v: number): number {
  if (!(v > 0) || !Number.isFinite(v)) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const f = v / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
}

/** Top of the y axis: the purchased limit where there is one (a flat CPU must not look full), 0-20 for TPS, otherwise a nice autoscale. */
export function chartMax(kind: MetricKind, limits: ScaleLimits, values: readonly (number | null)[]): number {
  const seen = Math.max(0, ...values.filter((v): v is number => typeof v === "number" && Number.isFinite(v)));
  switch (kind) {
    case "cpu":
      return Math.max(Math.max(1, limits.cpuCores) * 100, seen);
    case "ram":
      return limits.ramMb && limits.ramMb > 0 ? Math.max(limits.ramMb, seen) : niceMax(seen * 1.1);
    case "disk":
      return limits.diskMb && limits.diskMb > 0 ? Math.max(limits.diskMb, seen) : niceMax(seen * 1.1);
    case "tps":
      return 20;
    case "players":
      return Math.max(1, limits.maxPlayers, seen);
    case "net":
      return niceMax(seen * 1.1);
  }
}

/** 0..1 height of a value on the axis (clamped). */
export function yFraction(v: number, max: number): number {
  return max > 0 ? Math.min(1, Math.max(0, v / max)) : 0;
}

/** 0..1 horizontal position of a timestamp in a window that ends at `endT` and is `spanMs` wide (clamped). */
export function xFraction(t: number, endT: number, spanMs: number): number {
  return spanMs > 0 ? Math.min(1, Math.max(0, 1 - (endT - t) / spanMs)) : 1;
}

/** Translator the labels use (keys panel.graphs.now and panel.graphs.ago.*), so axis and tooltip read naturally in Arabic too. */
export type AgoT = (key: string, vars?: Record<string, string | number>) => string;

/** "now", "-30s", "-5m", "-6h" (or "قبل 5 د"): the age of a tick on the time axis. The axis always runs oldest to newest, left to right. */
export function relativeLabel(msAgo: number, t: AgoT): string {
  if (msAgo < 1000) return t("panel.graphs.now");
  if (msAgo % 3_600_000 === 0) return t("panel.graphs.ago.h", { n: msAgo / 3_600_000 });
  if (msAgo % 60_000 === 0) return t("panel.graphs.ago.m", { n: msAgo / 60_000 });
  return t("panel.graphs.ago.s", { n: Math.round(msAgo / 1000) });
}

/** How far back each x-axis tick sits, per range (oldest first). */
export const AXIS_TICKS_MS: Record<GraphRange, readonly number[]> = {
  live: [120_000, 90_000, 60_000, 30_000, 0],
  "5m": [300_000, 240_000, 180_000, 120_000, 60_000, 0],
  "1h": [3_600_000, 2_700_000, 1_800_000, 900_000, 0],
  "24h": [86_400_000, 64_800_000, 43_200_000, 21_600_000, 0],
};

/**
 * Where the keyboard cursor goes. Left/Right step one sample, PageUp/PageDown ten, Home/End jump to the ends. With no cursor
 * yet, any movement starts from the newest sample. Returns null for a key the chart does not use.
 */
export function moveCursor(index: number | null, key: string, count: number): number | null {
  if (count <= 0) return null;
  const last = count - 1;
  const from = index === null ? last : Math.min(last, Math.max(0, index));
  const clamp = (n: number) => Math.min(last, Math.max(0, n));
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      return index === null ? last : clamp(from - 1);
    case "ArrowRight":
    case "ArrowUp":
      return index === null ? last : clamp(from + 1);
    case "PageDown":
      return clamp(from - 10);
    case "PageUp":
      return clamp(from + 10);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}

/** The sample nearest to a pointer position inside the plot (time runs left to right whatever the page direction). */
export function indexFromPointer(clientX: number, left: number, width: number, times: readonly number[], endT: number, spanMs: number): number | null {
  if (!times.length || width <= 0) return null;
  const target = endT - spanMs + Math.min(1, Math.max(0, (clientX - left) / width)) * spanMs;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < times.length; i++) {
    const d = Math.abs(times[i] - target);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Delay before the next poll: the normal interval, doubling after each failure up to `capMs` (30 s by default). */
export function nextPollDelay(baseMs: number, failures: number, capMs = 30_000): number {
  return Math.min(Math.max(capMs, baseMs), baseMs * 2 ** Math.min(Math.max(0, failures), 5));
}

/** Appends a sample, keeping at most `keep` and dropping out-of-order or duplicate timestamps. */
export function appendSample<T extends { at: number }>(list: readonly T[], sample: T, keep: number): T[] {
  const last = list[list.length - 1];
  if (last && sample.at <= last.at) return list as T[];
  return [...list.slice(-(keep - 1)), sample];
}

/** Age of a reading for the tooltip: "now", "-45s", "-1m 20s", "-2h 5m" (localised). */
export function agoLabel(msAgo: number, t: AgoT): string {
  const s = Math.round(msAgo / 1000);
  if (s < 5) return t("panel.graphs.now");
  if (s < 60) return t("panel.graphs.ago.s", { n: s });
  if (s < 3600) return s % 60 ? t("panel.graphs.ago.ms", { m: Math.floor(s / 60), s: s % 60 }) : t("panel.graphs.ago.m", { n: Math.floor(s / 60) });
  const m = Math.round((s % 3600) / 60);
  return m ? t("panel.graphs.ago.hm", { h: Math.floor(s / 3600), m }) : t("panel.graphs.ago.h", { n: Math.floor(s / 3600) });
}

/** What a key press on the chart does: the new cursor index, or null to leave the key alone (modifier shortcuts stay with the browser). */
export function chartKeyAction(e: { key: string; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }, index: number | null, count: number): { next: number | null; handled: boolean } {
  if (e.altKey || e.ctrlKey || e.metaKey) return { next: index, handled: false };
  if (e.key === "Escape") return { next: null, handled: index !== null };
  const next = moveCursor(index, e.key, count);
  return next === null ? { next: index, handled: false } : { next, handled: true };
}

export type PathSegment = { x: number; y: number }[];

/** Splits a series into runs without gaps (null readings break the line instead of dropping to zero). */
export function toSegments(points: readonly { t: number; v: number | null }[], endT: number, spanMs: number, max: number): PathSegment[] {
  const out: PathSegment[] = [];
  let cur: PathSegment = [];
  for (const p of points) {
    if (p.v === null || !Number.isFinite(p.v)) {
      if (cur.length) out.push(cur);
      cur = [];
      continue;
    }
    cur.push({ x: xFraction(p.t, endT, spanMs), y: 1 - yFraction(p.v, max) });
  }
  if (cur.length) out.push(cur);
  return out;
}
