"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Flame, Gauge, Info, Loader2, Play, TriangleAlert } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { getProfileContext, runSparkProfiler, type ProfileContext } from "@/actions/advanced";
import { analyzeLag } from "@/lib/lag";
import type { Telemetry } from "@/lib/provisioner/types";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import type { CtrlServer } from "../server/types";
import { PanelCard, ToolHeader } from "./tool-header";

const ICON = { good: CheckCircle2, info: Info, warn: TriangleAlert, bad: Flame };
const TONE = { good: "text-text-primary border-border-strong", info: "text-text-secondary border-border-strong", warn: "text-status-pending border-status-pending/30", bad: "text-status-offline border-status-offline/30" };

export function LagProfilerTool({ server, history, onTool, running }: { server: CtrlServer; history: Telemetry[]; onTool: (tool: string) => void; running: boolean }) {
  const { t } = useT();
  const { run, pending } = useAction();
  const [ctx, setCtx] = useState<ProfileContext | null>(null);
  useEffect(() => {
    void getProfileContext(server.id).then((r) => r.ok && setCtx(r.data ?? null));
  }, [server.id]);

  const report = useMemo(() => {
    if (!ctx) return null;
    const live = history.filter((h) => h.status === "RUNNING");
    const tps = live.map((h) => h.tps).filter((x): x is number => x !== null);
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    return analyzeLag({
      tpsAvg: avg(tps),
      tpsMin: tps.length ? Math.min(...tps) : null,
      ramPct: live.length ? (avg(live.map((h) => h.memoryMb))! / (server.ramGb * 1024)) * 100 : null,
      cpuPct: avg(live.map((h) => h.cpuPercent)),
      cpuCores: server.cpuCores,
      ramGb: server.ramGb,
      viewDistance: ctx.viewDistance,
      simulationDistance: ctx.simulationDistance,
      maxPlayers: ctx.maxPlayers,
      players: live[live.length - 1]?.players ?? 0,
      plugins: ctx.plugins,
      software: server.software,
      jvmPreset: server.jvmPreset,
      crashes24h: ctx.crashes24h,
      oom24h: ctx.oom24h,
      worldMb: ctx.worldMb,
    });
  }, [ctx, history, server]);

  return (
    <div className="space-y-5">
      <ToolHeader icon={<Gauge className="h-5 w-5" />} title={t("panel.tool.profiler")}>
        {t("panel.tools.lag.sub")}
      </ToolHeader>
      {!report ? (
        <div className="grid gap-3 md:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse motion-reduce:animate-none rounded-2xl bg-bg-elevated" />)}</div>
      ) : (
        <>
          <PanelCard className="flex flex-wrap items-center gap-6" >
            <div className="relative flex h-28 w-28 items-center justify-center" data-testid="lag-score">
              <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90">
                <circle cx="18" cy="18" r="15.9" fill="none" stroke="var(--border-strong)" strokeWidth="3" />
                <circle cx="18" cy="18" r="15.9" fill="none" stroke={report.score >= 85 ? "var(--status-online)" : report.score >= 60 ? "var(--status-pending)" : "var(--status-offline)"} strokeWidth="3" strokeDasharray={`${running ? report.score : 0} 100`} strokeLinecap="round" />
              </svg>
              <span className="text-3xl font-semibold tabular-nums text-text-primary"><bdi>{running ? report.score : "–"}</bdi></span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xl font-semibold text-text-primary">{running ? t(`panel.tools.lag.verdict.${report.verdictKey}`) : t("panel.tools.lag.offline")}</div>
              <div className="text-sm text-text-secondary">{t(running ? "panel.tools.lag.samplesOn" : "panel.tools.lag.samplesOff", { n: history.length })}</div>
            </div>
            {ctx?.hasSpark ? (
              <button className="btn-ghost" disabled={pending || !running} onClick={() => run(() => runSparkProfiler(server.id), { refresh: false })}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} {t("panel.tools.lag.deep")}
              </button>
            ) : (
              <button className="btn-ghost btn-sm" onClick={() => onTool("plugins")} title={t("panel.tools.lag.installSparkTitle")}>{t("panel.tools.lag.installSpark")}</button>
            )}
          </PanelCard>
          <div className="space-y-2">
            {report.findings.map((f, i) => {
              const Icon = ICON[f.severity];
              return (
                <div key={i} className={cn("flex items-start gap-3 rounded-xl border bg-bg-surface p-4", TONE[f.severity])}>
                  <Icon className="mt-0.5 h-5 w-5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-text-primary">{t(`panel.tools.lag.${f.key}.t`, f.vars)}</div>
                    <div className="text-sm text-text-secondary">{t(`panel.tools.lag.${f.key}.d`, f.vars)}</div>
                    {f.fix && <div className="mt-1 text-sm text-text-secondary"><span aria-hidden="true">💡</span> {t(`panel.tools.lag.${f.key}.f`, f.vars)}</div>}
                  </div>
                  {f.tool && f.severity !== "good" && <button className="btn-ghost btn-sm shrink-0" onClick={() => onTool(f.tool!)}>{t("panel.tools.lag.fixIt")} <span aria-hidden="true" className="inline-block rtl:rotate-180">→</span></button>}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
