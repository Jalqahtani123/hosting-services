/** Pure helpers for the promo campaign queue (PromoCode.barQueueOrder). */

export type QueueEntry = { id: string; barQueueOrder: number | null };

/** Codes in queue order (nulls excluded). */
export function queuedIds(promos: QueueEntry[]): string[] {
  return promos.filter((p) => p.barQueueOrder !== null).sort((a, b) => (a.barQueueOrder ?? 0) - (b.barQueueOrder ?? 0)).map((p) => p.id);
}

/** Order assignments to persist: queued ids get 0..n-1, everything else gets null. */
export function queueAssignments(allIds: string[], queue: string[]): { id: string; barQueueOrder: number | null }[] {
  const q = [...new Set(queue.filter((id) => allIds.includes(id)))];
  return allIds.map((id) => ({ id, barQueueOrder: q.includes(id) ? q.indexOf(id) : null }));
}

/* ───────────── Storefront promo bar: pick + countdown (H1) ───────────── */


export type QueuedPromo = {
  code: string;
  active: boolean;
  expiresAt: Date | string | null;
  maxUses: number | null;
  uses: number;
  barQueueOrder: number | null;
  barTextEn: string | null;
  barTextAr: string | null;
};

const ms = (d: Date | string | null) => (d === null ? null : new Date(d).getTime());

/** A code is "live" when active, not expired and not used up. */
export function isPromoLive(p: Pick<QueuedPromo, "active" | "expiresAt" | "maxUses" | "uses">, now: Date): boolean {
  if (!p.active) return false;
  const exp = ms(p.expiresAt);
  if (exp !== null && exp <= now.getTime()) return false;
  if (p.maxUses !== null && p.maxUses - p.uses <= 0) return false;
  return true;
}

/** First live code in queue order (lowest barQueueOrder; ties by code) — null when nothing is queued/live. */
export function pickBarCampaign<T extends QueuedPromo>(promos: T[], now: Date): T | null {
  const live = promos.filter((p) => p.barQueueOrder !== null && isPromoLive(p, now));
  live.sort((a, b) => (a.barQueueOrder as number) - (b.barQueueOrder as number) || a.code.localeCompare(b.code));
  return live[0] ?? null;
}

/** Campaign text in the visitor's language, falling back to the other language field, then to the global settings text. */
export function campaignText(p: Pick<QueuedPromo, "barTextEn" | "barTextAr">, lang: "en" | "ar", fallbackEn: string | null, fallbackAr: string | null): string | null {
  const own = (lang === "ar" ? p.barTextAr : p.barTextEn)?.trim();
  if (own) return own;
  const settings = (lang === "ar" && fallbackAr?.trim() ? fallbackAr : fallbackEn)?.trim();
  return settings || null;
}

export type Countdown = { done: boolean; days: number; hours: number; minutes: number; seconds: number };

export function countdownParts(remainingMs: number): Countdown {
  const total = Math.max(0, Math.floor(remainingMs / 1000));
  return { done: total <= 0, days: Math.floor(total / 86400), hours: Math.floor((total % 86400) / 3600), minutes: Math.floor((total % 3600) / 60), seconds: total % 60 };
}

/** "2d 03:04:05" / "03:04:05" (digits only; the caller renders it with tabular-nums). */
export function formatCountdown(remainingMs: number): string {
  const c = countdownParts(remainingMs);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${c.days > 0 ? `${c.days}d ` : ""}${p(c.hours)}:${p(c.minutes)}:${p(c.seconds)}`;
}
