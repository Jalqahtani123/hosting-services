"use client";

import { Clock, Users } from "lucide-react";
import { CopyButton } from "@/components/ui/primitives";
import type { Telemetry } from "@/lib/provisioner/types";
import { cn } from "@/lib/utils";

export type SummaryAddress = { domain: string | null; numeric: string | null; masked: boolean };

function Tile({ label, className, children, testId }: { label: string; className?: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className={cn("min-w-0 rounded-xl border border-white/10 bg-black/20 px-3 py-2", className)} data-testid={testId}>
      <div className="mb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
      {children}
    </div>
  );
}

/** A value with a thin usage bar under it (CPU / RAM / Disk): used against the purchased limit. */
function Gauge({ value, limitLabel, pct, color, testId }: { value: string; limitLabel: string; pct: number | null; color: string; testId: string }) {
  return (
    <>
      <div className="truncate font-mono text-sm font-semibold tabular-nums text-white" data-testid={testId}>{value}</div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
        <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.round(Math.min(1, Math.max(0, pct ?? 0)) * 100)}%`, background: color }} />
      </div>
      <div className="mt-0.5 truncate text-[10px] tabular-nums text-slate-500">{limitLabel}</div>
    </>
  );
}

const STATUS_STYLE: Record<string, string> = {
  RUNNING: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  STARTING: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  STOPPING: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  INSTALLING: "border-violet-500/40 bg-violet-500/10 text-violet-300",
  CRASHED: "border-red-500/40 bg-red-500/10 text-red-300",
  SUSPENDED: "border-orange-500/40 bg-orange-500/10 text-orange-300",
};

/**
 * The one place that shows a server's live state: Status, address, Players, TPS, CPU, RAM and Disk.
 * Everything here appears once on the page; the sidebar and the console only add what is not in this strip.
 */
export function ServerSummary({
  status,
  statusLabel,
  uptimeLabel,
  running,
  latest,
  address,
  limits,
}: {
  status: string;
  statusLabel: string;
  uptimeLabel: string;
  running: boolean;
  latest: Telemetry | null;
  address: SummaryAddress;
  limits: { cpuCores: number; ramGb: number; storageGb: number };
}) {
  const live = running && latest;
  const cpuMax = limits.cpuCores * 100;
  const ramMax = limits.ramGb * 1024;
  const diskMax = limits.storageGb * 1024;
  const tps = live && latest.tps != null ? latest.tps : null;
  return (
    <div data-testid="server-summary" className="order-last grid w-full grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
      <Tile label="Status">
        <span className={cn("badge border", STATUS_STYLE[status] ?? "border-slate-500/30 bg-slate-500/10 text-slate-300")}>
          <span className={cn("h-2 w-2 rounded-full bg-current", (status === "RUNNING" || status === "STARTING") && "animate-pulse")} />
          {statusLabel}
        </span>
        <div className="mt-1 flex items-center gap-1 font-mono text-[11px] text-slate-400"><Clock className="h-3 w-3" /> {running ? uptimeLabel : "-"}</div>
      </Tile>
      <Tile label="Address" className="col-span-2" testId="header-address">
        <div className="space-y-1">
          {address.domain && (
            <div className="min-w-0" data-testid="header-domain"><CopyButton value={address.domain} /></div>
          )}
          {address.numeric ? (
            <div className="min-w-0" data-testid="header-ip-port">{address.masked ? <span className="font-mono text-xs text-slate-300">{address.numeric}</span> : <CopyButton value={address.numeric} />}</div>
          ) : (
            !address.domain && <span className="text-xs text-slate-500">Appears once the server is installed</span>
          )}
        </div>
      </Tile>
      <Tile label="Players" testId="header-players">
        <div className="flex items-center gap-1.5 font-mono text-sm font-semibold tabular-nums text-white">
          <Users className="h-3.5 w-3.5 text-slate-500" /> {live ? `${latest.players}${latest.maxPlayers ? ` / ${latest.maxPlayers}` : ""}` : "-"}
        </div>
      </Tile>
      <Tile label="TPS">
        <div className={cn("font-mono text-sm font-semibold tabular-nums", tps === null ? "text-slate-500" : tps >= 18 ? "text-emerald-300" : tps >= 15 ? "text-amber-300" : "text-red-300")} data-testid="summary-tps" title="Ticks per second. 20 is perfect, below 15 players feel lag.">
          {tps === null ? "-" : tps.toFixed(1)}
        </div>
        <div className="mt-0.5 text-[10px] text-slate-500">20 = no lag</div>
      </Tile>
      <Tile label="CPU">
        <Gauge value={live ? `${latest.cpuPercent.toFixed(0)}%` : "-"} limitLabel={`of ${cpuMax}% (${limits.cpuCores} vCPU)`} pct={live ? latest.cpuPercent / cpuMax : null} color="#38bdf8" testId="summary-cpu" />
      </Tile>
      <Tile label="RAM">
        <Gauge value={live ? `${Math.round(latest.memoryMb).toLocaleString("en-US")} MB` : "-"} limitLabel={`of ${ramMax.toLocaleString("en-US")} MB`} pct={live ? latest.memoryMb / ramMax : null} color="#a78bfa" testId="summary-ram" />
      </Tile>
      <Tile label="Disk">
        <Gauge value={latest?.diskMb != null ? `${latest.diskMb.toLocaleString("en-US")} MB` : "-"} limitLabel={`of ${limits.storageGb} GB`} pct={latest?.diskMb != null ? latest.diskMb / diskMax : null} color="#34d399" testId="summary-disk" />
      </Tile>
    </div>
  );
}
