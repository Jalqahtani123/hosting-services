/** Pure math + formatting for the ZimaOS host gauges on the admin command center (no Node imports → unit-testable). */

export type Tone = "ok" | "warn" | "bad";

export type HostStatsInput = {
  totalMemBytes: number;
  freeMemBytes: number;
  /** 1-minute load average */
  load1: number;
  cpuCount: number;
  disk: { freeGb: number; totalGb: number } | null;
};

export type Gauge = { used: number; total: number; percent: number; label: string; tone: Tone };

const GB = 1024 ** 3;

/** Clamp a ratio to a whole percent 0–100 (unknown / zero totals → 0). */
export function percent(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / total) * 100)));
}

export function bytesToGb(bytes: number, digits = 1): number {
  if (!Number.isFinite(bytes) || bytes < 0) return 0;
  const f = 10 ** digits;
  return Math.round((bytes / GB) * f) / f;
}

/** "3.4 GB" / "512 MB" style size. */
export function formatGb(gb: number): string {
  if (!Number.isFinite(gb) || gb < 0) return "-";
  if (gb < 1) return `${Math.round(gb * 1024)} MB`;
  if (gb >= 1000) return `${(gb / 1024).toFixed(1)} TB`;
  return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
}

export function toneFor(pct: number, warnAt = 75, badAt = 90): Tone {
  return pct >= badAt ? "bad" : pct >= warnAt ? "warn" : "ok";
}

export function ramGauge(totalMemBytes: number, freeMemBytes: number): Gauge {
  const total = bytesToGb(totalMemBytes);
  const used = bytesToGb(Math.max(0, totalMemBytes - freeMemBytes));
  const pct = percent(totalMemBytes - freeMemBytes, totalMemBytes);
  return { used, total, percent: pct, label: `${formatGb(used)} / ${formatGb(total)}`, tone: toneFor(pct) };
}

/** CPU load as a percentage of all cores (load 4.0 on 4 cores = 100 %, may exceed 100 → clamped). */
export function cpuGauge(load1: number, cpuCount: number): Gauge {
  const cores = Math.max(1, Math.floor(cpuCount) || 1);
  const load = Number.isFinite(load1) && load1 > 0 ? load1 : 0;
  const pct = percent(load, cores);
  return { used: Math.round(load * 100) / 100, total: cores, percent: pct, label: `${load.toFixed(2)} load / ${cores} cores`, tone: toneFor(pct) };
}

/** Disk gauge shows how full the disk is; the label states free / total. */
export function diskGauge(disk: { freeGb: number; totalGb: number } | null): Gauge | null {
  if (!disk || disk.totalGb <= 0) return null;
  const usedGb = Math.max(0, disk.totalGb - disk.freeGb);
  const pct = percent(usedGb, disk.totalGb);
  return { used: usedGb, total: disk.totalGb, percent: pct, label: `${formatGb(disk.freeGb)} free / ${formatGb(disk.totalGb)}`, tone: toneFor(pct, 80, 92) };
}

export function hostGauges(i: HostStatsInput) {
  return { ram: ramGauge(i.totalMemBytes, i.freeMemBytes), cpu: cpuGauge(i.load1, i.cpuCount), disk: diskGauge(i.disk) };
}

/** Pure RAM-guard decision: true = pause checkout (floor 0 = off; unknown free RAM never blocks). */
export function ramGuardTripped(minFreeGb: number, freeMemBytes: number | null | undefined): boolean {
  if (!(minFreeGb > 0)) return false;
  if (freeMemBytes === null || freeMemBytes === undefined || !Number.isFinite(freeMemBytes)) return false;
  return freeMemBytes / GB < minFreeGb;
}
