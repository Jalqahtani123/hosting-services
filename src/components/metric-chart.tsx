"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useT } from "@/components/i18n-provider";
import { AXIS_TICKS_MS, agoLabel, chartKeyAction, indexFromPointer, relativeLabel, summarize, toSegments, xFraction, yFraction, type GraphRange } from "@/lib/graph-math";

export type ChartPoint = { t: number; v: number | null };
export type ChartBand = { from: number; to: number; tone: "warn" | "bad" };

const W = 300;
const H = 100;
const BAND_COLOR = { warn: "var(--status-pending)", bad: "var(--status-offline)" } as const;

/**
 * Accessible time-series chart for one metric. The plot is a keyboard-focusable slider (arrow keys, Home, End, PageUp and
 * PageDown move a cursor that is announced as "time: value"), it has a hover / touch tooltip, a visually hidden summary and
 * an optional data table. Time always runs left to right, also in right-to-left pages; numbers and axis labels are LTR.
 * The y axis is fixed by `max` (the purchased limit, or 20 for TPS), never autoscaled to the data.
 */
export function MetricChart({
  testId,
  title,
  color = "var(--accent)",
  points,
  endT,
  range,
  max,
  format,
  bands = [],
  limitLabel,
  legend = [],
  state = "ok",
  message,
}: {
  testId: string;
  title: string;
  color?: string;
  points: ChartPoint[];
  /** timestamp at the right edge of the plot */
  endT: number;
  range: GraphRange;
  max: number;
  format: (v: number) => string;
  bands?: ChartBand[];
  /** e.g. "limit 4,096 MB" */
  limitLabel?: string;
  legend?: { color: string; label: string }[];
  /** "empty" and "unavailable" show `message` instead of a plot */
  state?: "ok" | "empty" | "unavailable";
  message?: string;
}) {
  const { t } = useT();
  const uid = useId().replace(/:/g, "");
  const spanMs = AXIS_TICKS_MS[range][0];
  const plot = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [table, setTable] = useState(false);

  const stats = useMemo(() => summarize(points.map((p) => p.v)), [points]);
  const segments = useMemo(() => toSegments(points, endT, spanMs, max), [points, endT, spanMs, max]);
  const times = useMemo(() => points.map((p) => p.t), [points]);
    const rangeName = t(`panel.graphs.rangeName.${range}`);
  const idx = cursor !== null && cursor < points.length ? cursor : null;
  const shownIdx = idx ?? points.length - 1;
  const shown = points[shownIdx];
  const cursorText = shown && shown.v !== null ? t("panel.graphs.aria.cursor", { time: agoLabel(endT - shown.t, t), value: format(shown.v) }) : "";
  const path = (seg: { x: number; y: number }[]) => seg.map((p, i) => `${i ? "L" : "M"}${(p.x * W).toFixed(1)},${(p.y * (H - 6) + 3).toFixed(1)}`).join(" ");
  const y = (v: number) => (1 - yFraction(v, max)) * (H - 6) + 3;

  const onKey = (e: React.KeyboardEvent) => {
    const { next, handled } = chartKeyAction(e, idx, points.length);
    if (!handled) return;
    e.preventDefault();
    setCursor(next);
  };
  const onPointer = (e: React.PointerEvent) => {
    const r = plot.current?.getBoundingClientRect();
    if (!r) return;
    setCursor(indexFromPointer(e.clientX, r.left, r.width, times, endT, spanMs));
  };

  const header = (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
      {state === "ok" && stats && (
        <div className="flex items-baseline gap-2" dir="ltr">
          <span className="num text-lg font-semibold tabular-nums text-text-primary" data-testid={`${testId}-current`}>{format(stats.current)}</span>
          {limitLabel && <span className="num text-[11px] tabular-nums text-text-secondary">{limitLabel}</span>}
        </div>
      )}
    </div>
  );

  if (state !== "ok" || !stats) {
    return (
      <figure className="min-w-0 rounded-2xl border border-border-subtle bg-bg-surface p-4" data-testid={testId} data-state={state === "ok" ? "empty" : state}>
        {header}
        <p role="status" className="mt-3 rounded-xl bg-bg-inset px-3 py-6 text-center text-sm text-text-secondary" data-testid={`${testId}-message`}>{message}</p>
      </figure>
    );
  }

  const summaryText = t("panel.graphs.aria.summary", { metric: title, range: rangeName, current: format(stats.current), min: format(stats.min), avg: format(stats.avg), max: format(stats.max) });
  const cx = shown ? xFraction(shown.t, endT, spanMs) : 1;

  return (
    <figure className="min-w-0 rounded-2xl border border-border-subtle bg-bg-surface p-4" data-testid={testId} data-state="ok">
      {header}
      <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-text-secondary" dir="ltr" data-testid={`${testId}-stats`}>
        {(["min", "avg", "max"] as const).map((k) => (
          <div key={k} className="flex gap-1">
            <dt>{t(`panel.graphs.stat.${k}`)}</dt>
            <dd className="num tabular-nums text-text-primary" data-testid={`${testId}-${k}`}>{format(stats[k])}</dd>
          </div>
        ))}
      </dl>
      <p className="sr-only" id={`${uid}-sum`}>{summaryText}</p>
      <p className="sr-only" id={`${uid}-hint`}>{t("panel.graphs.aria.hint")}</p>

      <div className="mt-2 grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-1.5" dir="ltr">
        <div className="num flex h-28 flex-col justify-between text-end text-[10px] tabular-nums text-text-secondary" aria-hidden="true">
          <span>{format(max)}</span>
          <span>{format(0)}</span>
        </div>
        <div
          ref={plot}
          role="slider"
          tabIndex={0}
          aria-label={t("panel.graphs.aria.chart", { metric: title, range: rangeName })}
          aria-describedby={`${uid}-sum ${uid}-hint`}
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={Math.max(0, points.length - 1)}
          aria-valuenow={Math.max(0, shownIdx)}
          aria-valuetext={cursorText}
          data-testid={`${testId}-plot`}
          onKeyDown={onKey}
          onBlur={() => setCursor(null)}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={(e) => e.pointerType === "mouse" && setCursor(null)}
          className="relative h-28 touch-pan-y overflow-hidden rounded-lg bg-bg-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg"
        >
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true" focusable="false">
            <defs>
              <linearGradient id={`g${uid}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity="0.35" />
                <stop offset="100%" stopColor={color} stopOpacity="0" />
              </linearGradient>
            </defs>
            {bands.map((b) => (
              <rect key={`${b.tone}${b.from}`} x="0" width={W} y={y(b.to)} height={Math.max(0, y(b.from) - y(b.to))} fill={BAND_COLOR[b.tone]} fillOpacity="0.12" />
            ))}
            {[0.25, 0.5, 0.75].map((f) => (
              <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="var(--border-subtle)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            ))}
            {segments.map((seg, i) =>
              seg.length > 1 ? (
                <g key={i}>
                  <path d={`${path(seg)} L${(seg[seg.length - 1].x * W).toFixed(1)},${H} L${(seg[0].x * W).toFixed(1)},${H} Z`} fill={`url(#g${uid})`} />
                  <path d={path(seg)} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
                </g>
              ) : (
                <path key={i} d={`${path(seg)} l0.01,0`} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              ),
            )}
            {idx !== null && shown && <line x1={cx * W} x2={cx * W} y1="0" y2={H} stroke="var(--text-secondary)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
          </svg>
          {idx !== null && shown && shown.v !== null && (
            <div
              className="num pointer-events-none absolute top-1 z-10 whitespace-nowrap rounded-lg border border-border-strong bg-bg-elevated px-2 py-1 text-[11px] tabular-nums text-text-primary shadow-lg"
              style={{ left: `${cx * 100}%`, transform: `translateX(${cx < 0.25 ? "0%" : cx > 0.75 ? "-100%" : "-50%"})` }}
              data-testid={`${testId}-tooltip`}
              aria-hidden="true"
            >
              <bdi className="text-text-secondary">{agoLabel(endT - shown.t, t)}</bdi> <b>{format(shown.v)}</b>
            </div>
          )}
        </div>
        <div />
        <div className="num mt-1 flex justify-between text-[10px] tabular-nums text-text-secondary" aria-hidden="true" data-testid={`${testId}-axis`}>
          {AXIS_TICKS_MS[range].map((ms) => <bdi key={ms}>{relativeLabel(ms, t)}</bdi>)}
        </div>
      </div>

      {legend.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-text-secondary">
          {legend.map((l) => (
            <li key={l.label} className="flex items-center gap-1.5"><span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: l.color }} aria-hidden="true" />{l.label}</li>
          ))}
        </ul>
      )}

      <button
        type="button"
        className="btn-ghost btn-sm mt-2 min-h-11 text-xs"
        aria-expanded={table}
        aria-controls={`${uid}-tbl`}
        onClick={() => setTable((v) => !v)}
        data-testid={`${testId}-table-toggle`}
      >
        {t(table ? "panel.graphs.table.hide" : "panel.graphs.table.show")}
      </button>
      {table && (
        <div id={`${uid}-tbl`} className="mt-2 max-h-48 overflow-auto rounded-lg border border-border-subtle" data-testid={`${testId}-table`}>
          <table className="w-full text-start text-xs" dir="ltr">
            <caption className="sr-only">{summaryText}</caption>
            <thead className="sticky top-0 bg-bg-elevated text-text-secondary">
              <tr><th scope="col" className="px-2 py-1 text-start">{t("panel.graphs.table.time")}</th><th scope="col" className="px-2 py-1 text-start">{t("panel.graphs.table.value")}</th></tr>
            </thead>
            <tbody className="num tabular-nums">
              {[...points].reverse().map((p, i) => (
                <tr key={`${p.t}-${i}`} className="border-t border-border-subtle">
                  <td className="px-2 py-1 text-text-secondary"><bdi>{agoLabel(endT - p.t, t)}</bdi></td>
                  <td className="px-2 py-1 text-text-primary">{p.v === null ? "-" : format(p.v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}
