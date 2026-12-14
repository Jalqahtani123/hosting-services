"use client";

import { Play, RotateCw, Square, Skull, Cpu, MemoryStick, Activity, Users, Clock } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { CopyButton } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status";
import { LineChart } from "@/components/charts";
import { serverPower } from "@/actions/server";
import type { PowerAction } from "@/lib/provisioner/types";
import type { CtrlProps } from "./types";
import { useTelemetry } from "./hooks";

function fmtUptime(s: number) {
  if (!s) return "—";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

export function PowerButtons({ serverId, status, canPower }: { serverId: string; status: string; canPower: boolean }) {
  const { run, pending } = useAction();
  const go = (a: PowerAction) => run(() => serverPower(serverId, a));
  const disabled = !canPower || pending || status === "INSTALLING" || status === "SUSPENDED";
  const running = status === "RUNNING" || status === "STARTING";
  return (
    <div className="flex flex-wrap gap-2">
      <button className="btn-primary btn-sm" disabled={disabled || running} onClick={() => go("start")}><Play className="h-3.5 w-3.5" /> Start</button>
      <button className="btn-accent btn-sm" disabled={disabled || !running} onClick={() => go("restart")}><RotateCw className="h-3.5 w-3.5" /> Restart</button>
      <button className="btn-ghost btn-sm" disabled={disabled || status === "STOPPED"} onClick={() => go("stop")}><Square className="h-3.5 w-3.5" /> Stop</button>
      <button
        className="btn-danger btn-sm"
        disabled={!canPower || pending || status === "STOPPED" || status === "INSTALLING"}
        onClick={() => confirm("Kill the process immediately? Unsaved world data may be lost.") && go("kill")}
      >
        <Skull className="h-3.5 w-3.5" /> Kill
      </button>
    </div>
  );
}

export function Overview({ server, perms, domainSuffix }: CtrlProps) {
  const { history, latest, error } = useTelemetry(server.isExternal && server.provisioner === "EXTERNAL" ? null : server.id);
  const status = latest?.status ?? server.status;
  const address = server.numericIp ? `${server.numericIp}:${server.port ?? 25565}` : null;
  const stats = [
    { label: "CPU", icon: Cpu, value: latest ? `${latest.cpuPercent}%` : "—", sub: `${server.cpuCores} vCPU (${server.cpuCores * 100}% max)` },
    { label: "Memory", icon: MemoryStick, value: latest ? `${(latest.memoryMb / 1024).toFixed(2)} GB` : "—", sub: `of ${server.ramGb} GB` },
    { label: "TPS", icon: Activity, value: latest?.tps != null ? latest.tps.toFixed(1) : "—", sub: "target 20.0" },
    { label: "Players", icon: Users, value: latest ? `${latest.players}${latest.maxPlayers ? ` / ${latest.maxPlayers}` : ""}` : "—", sub: "online now" },
    { label: "Uptime", icon: Clock, value: fmtUptime(latest?.uptimeSec ?? 0), sub: server.nodeName ? `${server.nodeFlag ?? ""} ${server.nodeName}` : "external" },
  ];
  return (
    <div className="space-y-5">
      <div className="card card-pad flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <StatusBadge status={status} />
            {server.startupDirty && <span className="badge bg-amber-500/15 text-amber-300">Startup changes pending — restart to apply</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {address && <CopyButton value={address} />}
            {server.subdomain && <CopyButton value={`${server.subdomain}.${domainSuffix}`} />}
          </div>
          {status === "SUSPENDED" && <p className="text-sm text-orange-300">Suspended: {server.suspendedReason ?? "contact support"}</p>}
        </div>
        <PowerButtons serverId={server.id} status={status} canPower={perms.power} />
      </div>
      {error && <p className="rounded-xl bg-amber-500/10 px-4 py-2 text-sm text-amber-300">{error}</p>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {stats.map((s) => (
          <div key={s.label} className="card p-4">
            <div className="flex items-center gap-2 text-xs uppercase tracking-wide text-zinc-400"><s.icon className="h-3.5 w-3.5" />{s.label}</div>
            <div className="mt-1 text-2xl font-bold text-white">{s.value}</div>
            <div className="text-xs text-zinc-500">{s.sub}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {[
          { label: "CPU %", values: history.map((h) => h.cpuPercent), max: server.cpuCores * 100, color: "var(--brand)", fmt: (v: number) => `${v.toFixed(0)}%` },
          { label: "RAM (MB)", values: history.map((h) => h.memoryMb), max: server.ramGb * 1024, color: "var(--accent)", fmt: (v: number) => `${v.toFixed(0)} MB` },
          { label: "TPS", values: history.map((h) => h.tps ?? 0), max: 20, color: "#f59e0b", fmt: (v: number) => v.toFixed(1) },
          { label: "Players", values: history.map((h) => h.players), max: Math.max(5, ...history.map((h) => h.maxPlayers)), color: "#38bdf8", fmt: (v: number) => v.toFixed(0) },
        ].map((c) => (
          <div key={c.label} className="card p-4">
            <div className="mb-2 flex justify-between text-sm">
              <span className="text-zinc-300">{c.label}</span>
              <span className="font-mono text-white">{c.values.length ? c.fmt(c.values[c.values.length - 1]) : "—"}</span>
            </div>
            <LineChart values={c.values.length ? c.values : [0]} max={c.max} color={c.color} label={c.label} format={c.fmt} />
          </div>
        ))}
      </div>
    </div>
  );
}
