/** Shared by the storefront ping chip and the /status ping tester: median of round-trip samples to /api/ping. */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Browser only. One warm-up request, then `samples` timed requests; returns the median in ms (or null when offline). */
export async function measureDohaPing(samples = 4): Promise<number | null> {
  await fetch(`/api/ping?warm=${Date.now()}`, { cache: "no-store" }).catch(() => undefined);
  const out: number[] = [];
  for (let i = 0; i < samples; i++) {
    const t0 = performance.now();
    try {
      await fetch(`/api/ping?i=${i}-${Date.now()}`, { cache: "no-store" });
      out.push(performance.now() - t0);
    } catch {
      /* skip failed sample */
    }
  }
  return median(out);
}
