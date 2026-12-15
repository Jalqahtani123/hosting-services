"use client";

import { useMemo } from "react";
import type { Telemetry } from "@/lib/provisioner/types";
import { lastWindow, sparkPoints } from "@/lib/sparkline";

function Spark({ label, value, unit, values, color, min, max }: { label: string; value: string; unit: string; values: number[]; color: string; min?: number; max?: number }) {
  const points = sparkPoints(values, 72, 24, { min, max });
  return (
    <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3 py-1.5" title={`${label} — last 60 seconds`}>
      <div>
        <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
        <div className="font-mono text-sm font-semibold tabular-nums text-white">{value}<span className="ml-0.5 text-[10px] font-normal text-slate-500">{unit}</span></div>
      </div>
      <svg width="72" height="24" viewBox="0 0 72 24" aria-hidden className="shrink-0">
        {points && <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />}
      </svg>
    </div>
  );
}

/** CPU %, RAM MB and TPS over the last 60 s from the telemetry history that already powers the charts. */
export function HeaderSparklines({ history, running }: { history: Telemetry[]; running: boolean }) {
  const recent = useMemo(() => lastWindow(history, 60_000), [history]);
  const last = recent[recent.length - 1];
  if (!running || !last) return null;
  const tpsValues = recent.map((s) => s.tps).filter((n): n is number => typeof n === "number");
  return (
    <div data-testid="header-sparklines" className="flex flex-wrap items-center gap-2">
      <Spark label="CPU" value={last.cpuPercent.toFixed(0)} unit="%" values={recent.map((s) => s.cpuPercent)} color="#38bdf8" min={0} max={100} />
      <Spark label="RAM" value={Math.round(last.memoryMb).toLocaleString("en-US")} unit="MB" values={recent.map((s) => s.memoryMb)} color="#a78bfa" min={0} max={last.memoryLimitMb || undefined} />
      {tpsValues.length > 0 && <Spark label="TPS" value={(last.tps ?? 0).toFixed(1)} unit="" values={tpsValues} color="#34d399" min={0} max={20} />}
    </div>
  );
}
