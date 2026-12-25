/** Tiny in-memory fixed-window rate limiter (per process). Good enough to blunt hammering of a public download route. */
export const RATE_LIMIT_MAX_KEYS = 10_000;

type Entry = { start: number; count: number; windowMs: number };

/** Capped fixed-window counters. Every entry carries its own window, so sweeps never drop another caller's longer window. */
export class WindowStore {
  private map = new Map<string, Entry>();

  /** Counts one hit for `key` (starting a new window when absent or expired) and returns the live entry. */
  hit(key: string, windowMs: number, now = Date.now()): { count: number; start: number } {
    const w = this.map.get(key);
    if (w && now - w.start < w.windowMs) {
      w.count++;
      return { count: w.count, start: w.start };
    }
    this.insert(key, { start: now, count: 1, windowMs }, now);
    return { count: 1, start: now };
  }

  /** Current window for `key` without counting a hit; null when absent or expired. */
  peek(key: string, now = Date.now()): { count: number; start: number } | null {
    const w = this.map.get(key);
    return w && now - w.start < w.windowMs ? { count: w.count, start: w.start } : null;
  }

  /** Overwrites `key` with an explicit count and window start. */
  set(key: string, count: number, windowMs: number, start = Date.now()): void {
    this.insert(key, { start, count, windowMs }, start);
  }

  delete(key: string): void {
    this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }

  private insert(key: string, entry: Entry, now: number): void {
    this.map.delete(key);
    if (this.map.size >= RATE_LIMIT_MAX_KEYS) {
      for (const [k, v] of this.map) if (now - v.start >= v.windowMs) this.map.delete(k);
      // Still full: drop the oldest entries (Map keeps insertion order) rather than forgetting every counter.
      for (const k of this.map.keys()) {
        if (this.map.size < RATE_LIMIT_MAX_KEYS) break;
        this.map.delete(k);
      }
    }
    this.map.set(key, entry);
  }
}

const windows = new WindowStore();
/** Sign-in/sign-up/reset counters live apart from the shared map so other traffic (or a flood of failure keys) can never evict a live block. */
export const authFailures = new WindowStore();
export const authBlocks = new WindowStore();

/** Counts one hit for `key`; false once more than `limit` hits landed inside the current `windowMs`. */
export function allowHit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  return windows.hit(key, windowMs, now).count <= limit;
}

export function resetRateLimits(): void {
  windows.clear();
  authFailures.clear();
  authBlocks.clear();
}

export function rateLimitSize(): number {
  return windows.size;
}
