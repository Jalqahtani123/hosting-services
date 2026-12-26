import type { Telemetry } from "./provisioner/types";
import { HISTORY_RANGE_MS, MAX_HISTORY_POINTS, summarize, type HistoryPoint, type HistoryRange, type HistoryResponse } from "./graph-math";

/**
 * Short-lived resource history, kept in the panel process only (no database): a ring buffer of compact samples per server.
 * Fed by the 30 s watchdog and by live telemetry reads. It is shared by everyone who can open that server, starts empty
 * when the panel restarts, and holds at most 24 h of samples for at most MAX_SERVERS servers (about 140 KB each when full,
 * so about 42 MB worst case; a server beyond that limit simply has no history).
 */

export const HISTORY_CAP = 2900; // one sample per 30 s bucket for 24 h, plus slack
export const MAX_SERVERS = 300;
/** At most one sample per 30 s wall-clock bucket, so 3 s live polls cannot shorten the 24 h window. */
export const BUCKET_MS = 30_000;
const START_CAPACITY = 128;
/** A ring that has not been written for this long belongs to a stopped server and may make room for a new one. */
const IDLE_MS = 10 * 60_000;
const STALE_MS = 25 * 60 * 60_000;
const TOMBSTONE_MS = 10 * 60_000;
const MAX_TOMBSTONES = 1000;

/**
 * Per ring: timestamps (f64), network counters (f64, they exceed f32 precision) and six f32 columns
 * (cpu, mem, memLimit, disk, tps, players). NaN = not reported. About 48 bytes a sample, allocated on demand.
 */
const VALS = 6;

type Ring = { at: Float64Array; net: Float64Array; vals: Float32Array; capacity: number; head: number; size: number; lastAt: number };
type Store = { rings: Map<string, Ring>; cleared: Map<string, number> };

const g = globalThis as unknown as { __driftTelemetryHistory?: Store };
function store(): Store {
  return (g.__driftTelemetryHistory ??= { rings: new Map(), cleared: new Map() });
}

export type Sample = { at: number; cpu: number; memMb: number; memLimitMb: number; diskMb: number | null; tps: number | null; players: number; rx: number | null; tx: number | null };

const finiteOr = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const orNaN = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
const orNull = (v: number) => (Number.isNaN(v) ? null : v);

function newRing(capacity: number): Ring {
  return { at: new Float64Array(capacity), net: new Float64Array(capacity * 2), vals: new Float32Array(capacity * VALS), capacity, head: 0, size: 0, lastAt: 0 };
}

/** Grows a ring that has not wrapped yet (head === size) towards HISTORY_CAP. */
function grow(r: Ring): Ring {
  const n = newRing(Math.min(HISTORY_CAP, r.capacity * 2));
  n.at.set(r.at);
  n.net.set(r.net);
  n.vals.set(r.vals);
  n.head = r.size; // unwrapped: samples sit in order from index 0 (head had wrapped to 0)
  n.size = r.size;
  n.lastAt = r.lastAt;
  return n;
}

/** Makes room for a new server: drops very old rings, then rings of servers that stopped reporting. False when the store is full of live servers. */
function makeRoom(rings: Map<string, Ring>, now: number): boolean {
  for (const [id, r] of rings) if (now - r.lastAt > STALE_MS) rings.delete(id);
  if (rings.size < MAX_SERVERS) return true;
  for (const [id, r] of rings) if (now - r.lastAt > IDLE_MS && rings.size >= MAX_SERVERS) rings.delete(id);
  return rings.size < MAX_SERVERS;
}

/**
 * Stores one reading of a running server. Returns false when it was skipped: not running, already one sample in this
 * 30 s bucket, out of order, taken before the server's history was cleared, or the store is full of live servers.
 */
export function recordTelemetry(serverId: string, t: Telemetry, now = Date.now()): boolean {
  if (t.status !== "RUNNING") return false;
  const at = Math.min(finiteOr(t.at, now), now + 60_000);
  const { rings, cleared } = store();
  const clearedAt = cleared.get(serverId);
  if (clearedAt !== undefined && at <= clearedAt) return false; // a read that was in flight while the server was deleted
  let ring = rings.get(serverId);
  if (ring && (at <= ring.lastAt || Math.floor(at / BUCKET_MS) === Math.floor(ring.lastAt / BUCKET_MS))) return false;
  if (!ring) {
    if (!makeRoom(rings, now)) return false;
    ring = newRing(START_CAPACITY);
    rings.set(serverId, ring);
  } else if (ring.size === ring.capacity && ring.capacity < HISTORY_CAP) {
    ring = grow(ring);
    rings.set(serverId, ring);
  }
  const i = ring.head;
  ring.at[i] = at;
  ring.net[i * 2] = orNaN(t.netRxBytes);
  ring.net[i * 2 + 1] = orNaN(t.netTxBytes);
  const o = i * VALS;
  const v = ring.vals;
  v[o] = Math.max(0, finiteOr(t.cpuPercent, 0));
  v[o + 1] = Math.max(0, finiteOr(t.memoryMb, 0));
  v[o + 2] = Math.max(0, finiteOr(t.memoryLimitMb, 0));
  v[o + 3] = orNaN(t.diskMb);
  v[o + 4] = orNaN(t.tps);
  v[o + 5] = Math.max(0, finiteOr(t.players, 0));
  ring.head = (ring.head + 1) % ring.capacity;
  ring.size = Math.min(ring.capacity, ring.size + 1);
  ring.lastAt = at;
  return true;
}

/** Forgets a server (deleted, terminated or archived) and refuses readings taken before this moment. */
export function clearTelemetryHistory(serverId: string, now = Date.now()): void {
  const { rings, cleared } = store();
  rings.delete(serverId);
  for (const [id, at] of cleared) if (now - at > TOMBSTONE_MS) cleared.delete(id);
  if (cleared.size < MAX_TOMBSTONES) cleared.set(serverId, now);
}

/** All samples of a server, oldest first. */
export function readSamples(serverId: string): Sample[] {
  const ring = store().rings.get(serverId);
  if (!ring) return [];
  const out: Sample[] = [];
  const start = (ring.head - ring.size + ring.capacity) % ring.capacity;
  for (let k = 0; k < ring.size; k++) {
    const i = (start + k) % ring.capacity;
    const o = i * VALS;
    const v = ring.vals;
    out.push({ at: ring.at[i], cpu: v[o], memMb: v[o + 1], memLimitMb: v[o + 2], diskMb: orNull(v[o + 3]), tps: orNull(v[o + 4]), players: v[o + 5], rx: orNull(ring.net[i * 2]), tx: orNull(ring.net[i * 2 + 1]) });
  }
  return out;
}

export function telemetryHistoryStats(): { servers: number; samples: number; bytes: number } {
  let samples = 0;
  let bytes = 0;
  for (const r of store().rings.values()) {
    samples += r.size;
    bytes += r.at.byteLength + r.net.byteLength + r.vals.byteLength;
  }
  return { servers: store().rings.size, samples, bytes };
}

export function resetTelemetryHistoryForTests(): void {
  store().rings.clear();
  store().cleared.clear();
}

/** KB/s between consecutive samples from the cumulative counters (0 when unknown or after a counter reset). */
function netRates(all: Sample[]): number[] {
  return all.map((s, i) => {
    const p = all[i - 1];
    if (!p || p.rx === null || s.rx === null || s.at <= p.at) return 0;
    const bytes = s.rx - p.rx + ((s.tx ?? 0) - (p.tx ?? 0));
    return bytes > 0 ? bytes / 1024 / ((s.at - p.at) / 1000) : 0;
  });
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const meanOrNull = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? mean(v) : null;
};

/** The samples of the last `range`, averaged into at most 240 points, with min / avg / max over the raw samples. */
export function getHistory(serverId: string, range: HistoryRange, now = Date.now()): HistoryResponse {
  const spanMs = HISTORY_RANGE_MS[range];
  const from = now - spanMs;
  const all = readSamples(serverId);
  const rates = netRates(all);
  const rows = all.map((s, i) => ({ s, net: rates[i] })).filter((r) => r.s.at >= from && r.s.at <= now + 60_000);

  const bucketMs = Math.ceil(spanMs / MAX_HISTORY_POINTS);
  const groups: (typeof rows)[] = [];
  if (rows.length <= MAX_HISTORY_POINTS) for (const r of rows) groups.push([r]);
  else {
    const byBucket = new Map<number, typeof rows>();
    for (const r of rows) {
      const b = Math.min(MAX_HISTORY_POINTS - 1, Math.floor((r.s.at - from) / bucketMs));
      const list = byBucket.get(b);
      if (list) list.push(r);
      else byBucket.set(b, [r]);
    }
    groups.push(...[...byBucket.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v));
  }
  const points: HistoryPoint[] = groups.map((grp) => {
    const tpsVals = grp.map((r) => r.s.tps);
    const tpsNums = tpsVals.filter((x): x is number => x !== null);
    return {
      t: Math.round(mean(grp.map((r) => r.s.at))),
      cpu: mean(grp.map((r) => r.s.cpu)),
      memMb: mean(grp.map((r) => r.s.memMb)),
      diskMb: meanOrNull(grp.map((r) => r.s.diskMb)),
      tps: meanOrNull(tpsVals),
      tpsMin: tpsNums.length ? Math.min(...tpsNums) : null,
      players: mean(grp.map((r) => r.s.players)),
      netKBps: mean(grp.map((r) => r.net)),
    };
  });

  const lastRow = rows[rows.length - 1];
  return {
    range,
    from,
    to: now,
    oldestAt: all[0]?.at ?? null,
    sampleCount: rows.length,
    memLimitMb: lastRow && lastRow.s.memLimitMb > 0 ? lastRow.s.memLimitMb : null,
    points,
    summary: {
      cpu: summarize(rows.map((r) => r.s.cpu)),
      memMb: summarize(rows.map((r) => r.s.memMb)),
      diskMb: summarize(rows.map((r) => r.s.diskMb)),
      tps: summarize(rows.map((r) => r.s.tps)),
      players: summarize(rows.map((r) => r.s.players)),
      netKBps: summarize(rows.map((r) => r.net)),
    },
  };
}
