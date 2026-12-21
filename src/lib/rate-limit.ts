/** Tiny in-memory fixed-window rate limiter (per process). Good enough to blunt hammering of a public download route. */
const windows = new Map<string, { start: number; count: number }>();
export const RATE_LIMIT_MAX_KEYS = 10_000;

/** Counts one hit for `key`; false once more than `limit` hits landed inside the current `windowMs`. */
export function allowHit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const w = windows.get(key);
  if (!w || now - w.start >= windowMs) {
    if (windows.size >= RATE_LIMIT_MAX_KEYS) {
      for (const [k, v] of windows) if (now - v.start >= windowMs) windows.delete(k);
      // Still full: drop the oldest entries (Map keeps insertion order) rather than forgetting every counter.
      for (const k of windows.keys()) {
        if (windows.size < RATE_LIMIT_MAX_KEYS) break;
        windows.delete(k);
      }
    }
    windows.delete(key);
    windows.set(key, { start: now, count: 1 });
    return true;
  }
  w.count++;
  return w.count <= limit;
}

export function resetRateLimits(): void {
  windows.clear();
}

export function rateLimitSize(): number {
  return windows.size;
}
