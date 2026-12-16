/** When to warn an owner about RAM / TPS (pure, unit-tested). Memory is always clamped to the purchased RAM. */
export type AlertInput = {
  memoryMb: number;
  memoryLimitMb: number;
  tps: number | null;
  players: number;
  alertRamPercent: number;
  alertTpsBelow: number;
};

export function clampedRamPct(memoryMb: number, memoryLimitMb: number): number {
  if (!memoryLimitMb || memoryLimitMb <= 0) return 0;
  return Math.min(100, Math.max(0, (memoryMb / memoryLimitMb) * 100));
}

export function evaluateAlert(i: AlertInput): { ramPct: number; highRam: boolean; lowTps: boolean } {
  const ramPct = clampedRamPct(i.memoryMb, i.memoryLimitMb);
  const lowTps = i.tps !== null && i.tps < i.alertTpsBelow;
  // Java reserves its heap up front: an idle server (nobody online, TPS fine) reading high RAM is normal, not an alert.
  const idle = i.players === 0 && !lowTps;
  return { ramPct, lowTps, highRam: ramPct >= i.alertRamPercent && !idle };
}

/** Collapses repeated notices about the same server and subject, keeping the newest (pure). */
export function dedupeNotices<T extends { serverId?: string | null; title: string; createdAt: string | Date }>(list: T[]): T[] {
  const seen = new Map<string, T>();
  const key = (n: T) => `${n.serverId ?? ""}|${n.title.replace(/\d+(\.\d+)?%?/g, "#")}`;
  for (const n of list) {
    const cur = seen.get(key(n));
    if (!cur || new Date(n.createdAt).getTime() > new Date(cur.createdAt).getTime()) seen.set(key(n), n);
  }
  return list.filter((n) => seen.get(key(n)) === n);
}

const READY_RE = /^[^\p{L}\p{N}]*(.+) is ready$/u;

/** Strips leading emoji / symbols from a notice title so cards stay neutral. */
export function plainNoticeTitle(title: string): string {
  return title.replace(/^[^\p{L}\p{N}]+/u, "").trim();
}

type ReadyNotice = { id: string; title: string; body: string; level: string; link: string | null; createdAt: string; ids?: string[] };

/**
 * Collapses several "<name> is ready" notices into one "N servers ready" line (pure). The merged notice keeps every
 * original id in `ids` so dismissing it marks all of them read. A single ready notice only loses its emoji.
 */
export function collapseReadyNotices<T extends ReadyNotice>(list: T[]): T[] {
  const ready = list.filter((n) => READY_RE.test(n.title));
  const clean = (n: T): T => ({ ...n, title: plainNoticeTitle(n.title) });
  if (ready.length < 2) return list.map((n) => (ready.includes(n) ? clean(n) : n));
  const newest = ready.reduce((a, b) => (new Date(b.createdAt).getTime() > new Date(a.createdAt).getTime() ? b : a));
  const merged: T = { ...newest, id: newest.id, ids: ready.map((n) => n.id), title: `${ready.length} servers ready`, body: "Your servers finished installing.", link: "/dashboard" };
  let placed = false;
  const out: T[] = [];
  for (const n of list) {
    if (!ready.includes(n)) out.push(n);
    else if (!placed) {
      out.push(merged);
      placed = true;
    }
  }
  return out;
}
