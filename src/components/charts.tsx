"use client";

import { useId } from "react";

/** Lightweight responsive SVG area chart used for live telemetry. */
export function LineChart({
  values,
  max,
  color = "var(--accent)",
  height = 80,
  format = (v: number) => v.toFixed(0),
  label,
}: {
  values: number[];
  max?: number;
  color?: string;
  height?: number;
  format?: (v: number) => string;
  label: string;
}) {
  const id = useId().replace(/:/g, "");
  const w = 300;
  const data = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0];
  const top = Math.max(max ?? 0, ...data, 1);
  const step = w / (data.length - 1);
  const pts = data.map((v, i) => [i * step, height - (Math.max(0, v) / top) * (height - 6) - 3] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${w},${height} L0,${height} Z`;
  const last = data[data.length - 1] ?? 0;
  return (
    <figure className="w-full" aria-label={`${label}: ${format(last)}`}>
      <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className="h-20 w-full overflow-visible">
        <defs>
          <linearGradient id={`g${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2={w} y1={height * f} y2={height * f} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
        ))}
        <path d={area} fill={`url(#g${id})`} />
        <path d={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
    </figure>
  );
}
