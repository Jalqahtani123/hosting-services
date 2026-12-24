"use client";

import { LineChart } from "@/components/charts";
import type { DemoSeries, DemoState } from "@/lib/demo-sim";
import { SERIES_POINTS } from "@/lib/demo-sim";
import { useDemo } from "./demo-context";

const TICK_SECONDS = 1.5;

/**
 * Twin of the real console tab's resources card (same container classes), fed by the demo's deterministic series.
 * Pure rendering: no timers or storage here, the panel's 1.5 s tick advances the series. The SVG has no transitions, so
 * there is nothing to switch off for prefers-reduced-motion.
 */
export function DemoChart({ series, state }: { series: DemoSeries; state: DemoState }) {
  const { tr } = useDemo();
  const cpu = series.cpu[series.cpu.length - 1] ?? 0;
  const net = series.net[series.net.length - 1] ?? 0;
  const netText = net.toFixed(1);
  const cpuLabel = tr("demo.chart.cpuLabel", { v: cpu });
  const netLabel = tr("demo.chart.netLabel", { v: netText });
  return (
    <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4" data-testid="demo-chart" data-state={state}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-xs font-semibold text-text-primary">{tr("demo.chart.title")}</h3>
        <span className="text-[11px] text-text-secondary" data-testid="demo-chart-hint">
          {state === "CRASHED" ? tr("demo.chart.offline") : state === "STARTING" ? tr("demo.chart.starting") : tr("demo.chart.window", { s: Math.round(SERIES_POINTS * TICK_SECONDS) })}
        </span>
      </div>
      <div className="mt-2 grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-text-secondary">{tr("demo.chart.cpu")}</span>
            <span className="num font-mono text-sm tabular-nums text-text-primary" dir="ltr" aria-hidden data-testid="demo-chart-cpu">{cpu}%</span>
          </div>
          <div role="img" aria-label={cpuLabel}>
            <LineChart values={series.cpu} max={100} color="var(--status-online)" label={tr("demo.chart.cpu")} height={48} />
          </div>
        </div>
        <div className="min-w-0">
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-text-secondary">{tr("demo.chart.net")}</span>
            <span className="num font-mono text-sm tabular-nums text-text-primary" dir="ltr" aria-hidden data-testid="demo-chart-net">{netText} KB/s</span>
          </div>
          <div role="img" aria-label={netLabel}>
            <LineChart values={series.net} color="var(--status-info)" label={tr("demo.chart.net")} height={48} />
          </div>
        </div>
      </div>
    </div>
  );
}
