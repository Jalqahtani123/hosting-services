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
