"use client";

import { LineChart } from "@/components/charts";
import type { Telemetry } from "@/lib/provisioner/types";
import { netRate } from "../server/hooks";

export function LiveResources({ history, cpuCores, ramGb, storageGb }: { history: Telemetry[]; cpuCores: number; ramGb: number; storageGb: number }) {
  const net = history.map((h, i) => netRate(history[i - 1], h));
  const latest = history[history.length - 1];
  const charts = [
    { label: "CPU", values: history.map((h) => h.cpuPercent), max: cpuCores * 100, color: "#818cf8", text: latest ? `${latest.cpuPercent.toFixed(0)}%` : "—", help: `of ${cpuCores * 100}% (${cpuCores} vCPU)` },
    { label: "Memory", values: history.map((h) => h.memoryMb), max: ramGb * 1024, color: "#a78bfa", text: latest ? `${Math.round(latest.memoryMb).toLocaleString("en-US")} / ${(ramGb * 1024).toLocaleString("en-US")} MB` : "—", help: `used / allocated` },
    { label: "Disk", values: history.map((h) => h.diskMb ?? 0), max: storageGb * 1024, color: "#38bdf8", text: latest?.diskMb != null ? `${latest.diskMb.toLocaleString("en-US")} MB` : "—", help: `of ${storageGb} GB` },
    { label: "TPS", values: history.map((h) => h.tps ?? 0), max: 20, color: "#fbbf24", text: latest?.tps != null ? latest.tps.toFixed(1) : "—", help: "20 = no lag" },
    { label: "Network", values: net, max: undefined, color: "#34d399", text: `${(net[net.length - 1] ?? 0).toFixed(1)} KB/s`, help: "in + out" },
  ];
  return (
    <div className="rounded-2xl border border-indigo-400/10 bg-[#121530]/80 p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <div className="font-semibold text-white">Live Resources</div>
          <div className="text-xs text-slate-400">CPU load, memory, disk, TPS, and live network traffic update in real time.</div>
        </div>
        <span className="badge border border-emerald-500/30 bg-emerald-500/10 text-emerald-300"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" /> Live</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {charts.map((c) => (
          <div key={c.label} className="rounded-xl border border-white/5 bg-black/20 p-3">
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-slate-400">{c.label}</span>
              <span className="font-mono text-sm tabular-nums text-white" data-testid={`live-${c.label.toLowerCase()}`}>{c.text}</span>
            </div>
            <LineChart values={c.values.length ? c.values : [0]} max={c.max} color={c.color} label={c.label} height={60} />
            <div className="text-[10px] tabular-nums text-slate-500">{c.help}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
