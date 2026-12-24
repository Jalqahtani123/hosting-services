/** Pure helpers for the storefront's measured-uptime line; reads the same UptimeDay rows the /status page shows. */

/** Fewer sampled days than this and no figure is shown (a tiny sample would read as a flattering 100%). */
export const UPTIME_MIN_DAYS = 7;
/** The window the status page keeps (30 Qatar days). */
export const UPTIME_MAX_DAYS = 30;
/** Sampled minutes required in total: at least half of the minimum window must actually have been measured. */
const MIN_TOTAL_MINUTES = UPTIME_MIN_DAYS * 720;

/** Days that hold at least one measured minute (what "Collecting data (N of 30 days)" counts). */
export function sampledDays(rows: readonly Pick<UptimeRow, "totalMinutes">[]): number {
  return rows.filter((r) => r.totalMinutes > 0).length;
}

export type UptimeRow = { day: Date; upMinutes: number; totalMinutes: number };
export type UptimeSummary = { pct: number; days: number };

const DAY_MS = 86_400_000;

/**
 * Uptime of one node. `today` is the current Qatar day (Date at UTC midnight, as `qatarDay` returns).
 * Returns null until at least UPTIME_MIN_DAYS days hold samples. The label covers the CALENDAR span from the
 * earliest sampled day to today (max 30), not the count of sampled days, so gaps never shrink the stated window.
 * The percentage is rounded DOWN to one decimal so it never overstates (99.96 -> 99.9).
 */
export function summarizeUptime(rows: readonly UptimeRow[], today: Date): UptimeSummary | null {
  const sampled = rows.filter((r) => r.totalMinutes > 0);
  if (sampled.length < UPTIME_MIN_DAYS) return null;
  const total = sampled.reduce((a, r) => a + r.totalMinutes, 0);
  if (total < MIN_TOTAL_MINUTES) return null;
  const earliest = Math.min(...sampled.map((r) => r.day.getTime()));
  const days = Math.max(UPTIME_MIN_DAYS, Math.min(UPTIME_MAX_DAYS, Math.round((today.getTime() - earliest) / DAY_MS) + 1));
  // the sampled days must cover at least half of the labelled span, so sparse data never reads as a long window
  if (sampled.length * 2 < days) return null;
  const up = Math.min(total, sampled.reduce((a, r) => a + Math.max(0, r.upMinutes), 0));
  return { pct: Math.floor((up * 1000) / total) / 10, days };
}
