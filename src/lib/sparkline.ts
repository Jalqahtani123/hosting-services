/** Pure helpers for the tiny inline SVG sparklines in the server panel header. */

/** Keep only samples from the last `windowMs` (default 60 s), measured against the newest sample. */
export function lastWindow<T extends { at: number }>(samples: T[], windowMs = 60_000): T[] {
  if (!samples.length) return [];
  const newest = samples[samples.length - 1].at;
  return samples.filter((s) => newest - s.at <= windowMs);
}

/** SVG polyline `points` string scaled into a w×h box (1px padding). Flat/empty/single series stay valid. */
export function sparkPoints(values: number[], w: number, h: number, opts: { min?: number; max?: number } = {}): string {
  const v = values.filter((n) => Number.isFinite(n));
  if (!v.length) return "";
  const lo = opts.min ?? Math.min(...v);
  const hi = opts.max ?? Math.max(...v);
  const span = hi - lo || 1;
  const pad = 1;
  const stepX = v.length > 1 ? (w - pad * 2) / (v.length - 1) : 0;
  return v
    .map((n, i) => {
      const x = v.length > 1 ? pad + i * stepX : w / 2;
      const y = h - pad - ((Math.min(hi, Math.max(lo, n)) - lo) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}
