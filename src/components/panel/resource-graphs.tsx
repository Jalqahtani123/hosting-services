"use client";

import { Activity } from "lucide-react";
import { useMemo, useState } from "react";
import { MetricChart, type ChartPoint } from "@/components/metric-chart";
import { useT } from "@/components/i18n-provider";
import { GRAPH_RANGES, LIVE_SPAN_MS, chartMax, type GraphRange, type HistoryRange, type ScaleLimits } from "@/lib/graph-math";
import { LAG_THRESHOLDS } from "@/lib/lag";
import { isProxy } from "@/lib/minecraft";
import type { Telemetry } from "@/lib/provisioner/types";
import { cn } from "@/lib/utils";
import { netRate, useHistory } from "../server/hooks";
import type { CtrlServer } from "../server/types";
import { ToolHeader } from "./tool-header";

type Series = { cpu: ChartPoint[]; ram: ChartPoint[]; disk: ChartPoint[]; tps: ChartPoint[]; players: ChartPoint[]; net: ChartPoint[] };

function liveSeries(history: Telemetry[]): { series: Series; endT: number } {
  const running = history.filter((h) => h.status === "RUNNING");
  const endT = running[running.length - 1]?.at ?? 0;
  const keep = running.filter((h) => h.at >= endT - LIVE_SPAN_MS);
  const pick = (f: (h: Telemetry, i: number) => number | null): ChartPoint[] => keep.map((h, i) => ({ t: h.at, v: f(h, i) }));
  return {
    endT,
    series: {
      cpu: pick((h) => h.cpuPercent),
      ram: pick((h) => h.memoryMb),
      disk: pick((h) => h.diskMb),
      tps: pick((h) => h.tps),
      players: pick((h) => h.players),
      net: pick((h, i) => (i === 0 ? null : netRate(keep[i - 1], h))),
    },
  };
}

/** The full "Resources" tool: CPU, RAM, storage, TPS, players and network over Live / 5m / 1h / 24h. */
export function ResourceGraphs({ server, history, running, liveError }: { server: CtrlServer; history: Telemetry[]; running: boolean; liveError: string | null }) {
  const { t, lang } = useT();
  const [range, setRange] = useState<GraphRange>("live");
  const hist = useHistory(server.id, range === "live" ? null : (range as HistoryRange));
  const showTps = !isProxy(server.software);

  const live = useMemo(() => liveSeries(history), [history]);
  const { series, endT } = useMemo(() => {
    if (range === "live" || !hist.data) return { series: live.series, endT: live.endT };
    const p = hist.data.points;
    const pick = (f: (x: (typeof p)[number]) => number | null): ChartPoint[] => p.map((x) => ({ t: x.t, v: f(x) }));
    return {
      endT: hist.data.to,
      series: { cpu: pick((x) => x.cpu), ram: pick((x) => x.memMb), disk: pick((x) => x.diskMb), tps: pick((x) => x.tps), players: pick((x) => x.players), net: pick((x) => x.netKBps) } satisfies Series,
    };
  }, [range, hist.data, live]);

  const latest = history[history.length - 1] ?? null;
  const limits: ScaleLimits = { cpuCores: server.cpuCores, ramMb: server.ramGb * 1024, diskMb: server.storageGb * 1024, maxPlayers: server.maxPlayers ?? latest?.maxPlayers ?? 0 };
  const mb = (v: number) => `${Math.round(v).toLocaleString("en-US")} MB`;
  const kbps = (v: number) => `${v.toFixed(1)} ${t("panel.graphs.unit.kbps")}`;

  // Why a chart has nothing to draw, if it has not: loading, an error, an offline server or just no readings yet.
  const loadingHistory = range !== "live" && !hist.data && !hist.error;
  const blocked = (s: ChartPoint[]): { state: "empty"; message: string } | null => {
    if (range !== "live" && hist.error && !hist.data) return { state: "empty", message: t("panel.graphs.error") };
    if (loadingHistory) return { state: "empty", message: t("panel.graphs.loading") };
    if (s.length < 2) {
      if (range === "live") return { state: "empty", message: liveError && !history.length ? t("panel.graphs.liveError") : running ? t("panel.graphs.empty") : t("panel.graphs.offline") };
      return { state: "empty", message: t("panel.graphs.emptyHistory") };
    }
    return null;
  };
  const common = (s: ChartPoint[]) => {
    const b = blocked(s);
    return b ?? ({ state: "ok" } as const);
  };
  const notReported = (s: ChartPoint[]) => !blocked(s) && s.every((p) => p.v === null);

  const tpsLegend = [
    { color: "var(--accent)", label: t("panel.graphs.tpsPerfect") },
    { color: "var(--status-pending)", label: t("panel.graphs.band.warn") },
    { color: "var(--status-offline)", label: t("panel.graphs.band.bad") },
  ];
  const chart = (id: string, kind: "cpu" | "ram" | "disk" | "tps" | "players" | "net", s: ChartPoint[], title: string, color: string, format: (v: number) => string, extra: { bands?: Parameters<typeof MetricChart>[0]["bands"]; limitLabel?: string; legend?: { color: string; label: string }[] } = {}) => {
    const base = notReported(s) ? ({ state: "unavailable", message: t("panel.graphs.notReported") } as const) : common(s);
    return (
      <MetricChart
        key={id}
        testId={`graph-${id}`}
        title={title}
        color={color}
        points={s}
        endT={endT}
        range={range}
        max={chartMax(kind, limits, s.map((p) => p.v))}
        format={format}
        {...extra}
        {...base}
      />
    );
  };

  return (
    <div className="space-y-4" data-testid="resource-graphs">
      <ToolHeader icon={<Activity className="h-5 w-5" />} title={t("panel.tool.resources")}>{t("panel.graphs.sub")}</ToolHeader>
      <div role="group" aria-label={t("panel.graphs.range.label")} className="flex flex-wrap gap-2" data-testid="graph-ranges">
        {GRAPH_RANGES.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={range === r}
            onClick={() => setRange(r)}
            data-testid={`graph-range-${r}`}
            className={cn("btn-ghost min-h-11 min-w-11 px-4 text-sm", range === r && "border-accent-primary bg-accent-muted text-text-primary")}
          >
            {t(`panel.graphs.range.${r}`)}
          </button>
        ))}
      </div>
      <p className="text-xs text-text-secondary" data-testid="graph-note">
        {range === "live" ? t("panel.graphs.note.live") : t("panel.graphs.note.history")}
        {range !== "live" && hist.data?.oldestAt ? <> {t("panel.graphs.since", { time: `\u2066${new Date(hist.data.oldestAt).toLocaleString(lang === "ar" ? "ar-u-nu-latn" : "en-GB")}\u2069` })}</> : null}
      </p>
      {range !== "live" && hist.error && hist.data && (
        <p role="status" className="rounded-xl bg-status-pending/10 px-3 py-2 text-xs text-status-pending" data-testid="graph-stale">{t("panel.graphs.stale")}</p>
      )}
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
        {chart("cpu", "cpu", series.cpu, t("panel.graphs.metric.cpu"), "var(--accent)", (v) => `${v.toFixed(0)}%`, { limitLabel: t("panel.graphs.limit", { v: `${server.cpuCores * 100}%` }) })}
        {chart("ram", "ram", series.ram, t("panel.graphs.metric.ram"), "var(--status-info)", mb, { limitLabel: t("panel.graphs.limit", { v: mb(limits.ramMb ?? 0) }) })}
        {showTps && chart("tps", "tps", series.tps, t("panel.graphs.metric.tps"), "var(--accent)", (v) => v.toFixed(1), {
          bands: [{ from: 0, to: LAG_THRESHOLDS.tpsBad, tone: "bad" }, { from: LAG_THRESHOLDS.tpsBad, to: LAG_THRESHOLDS.tpsGood, tone: "warn" }],
          legend: tpsLegend,
        })}
        {chart("disk", "disk", series.disk, t("panel.graphs.metric.disk"), "var(--status-online)", mb, { limitLabel: t("panel.graphs.limit", { v: mb(limits.diskMb ?? 0) }) })}
        {chart("players", "players", series.players, t("panel.graphs.metric.players"), "var(--status-online)", (v) => String(Math.round(v)), limits.maxPlayers ? { limitLabel: t("panel.graphs.limit", { v: String(limits.maxPlayers) }) } : {})}
        {chart("net", "net", series.net, t("panel.graphs.metric.net"), "var(--status-info)", kbps)}
      </div>
    </div>
  );
}
