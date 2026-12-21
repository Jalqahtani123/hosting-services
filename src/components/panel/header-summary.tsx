"use client";

import { Clock, Users } from "lucide-react";
import { CopyButton } from "@/components/ui/primitives";
import type { Telemetry } from "@/lib/provisioner/types";
import { cn } from "@/lib/utils";

export type SummaryAddress = { domain: string | null; numeric: string | null; masked: boolean };

/**
 * Where players connect: the domain and the IP:port as copy pills. It lives in the sticky bar of the panel header; on a
 * phone the pills wrap onto a second line and shorten their text instead of running off the edge.
 */
export function AddressPill({ address, className }: { address: SummaryAddress; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-1.5 max-lg:flex-nowrap max-lg:gap-1 max-lg:[&>div]:min-w-0 max-lg:[&>div]:flex-1 max-lg:[&_button]:w-full max-lg:[&_button]:justify-between max-lg:[&_button]:px-2 max-lg:[&_button]:text-[11px]", className)} data-testid="header-address">
      {address.domain && (
        <div className="min-w-0" data-testid="header-domain"><CopyButton value={address.domain} /></div>
      )}
      {address.numeric ? (
        <div className="min-w-0" data-testid="header-ip-port">{address.masked ? <span className="num text-xs text-zinc-300">{address.numeric}</span> : <CopyButton value={address.numeric} />}</div>
      ) : (
        !address.domain && <span className="text-xs text-zinc-500">Appears once the server is installed</span>
      )}
    </div>
  );
}

function Chip({ label, className, children, testId }: { label: string; className?: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className={cn("card-2 w-[112px] min-w-0 px-3 py-2 lg:w-auto", className)} data-testid={testId}>
      <div className="eyebrow mb-0.5 text-[10px]">{label}</div>
      {children}
    </div>
  );
}

/** A value with a thin ice-cyan usage bar under it (CPU / RAM / Disk): used against the purchased limit. */
function Gauge({ value, limitLabel, pct, testId }: { value: string; limitLabel: string; pct: number | null; testId: string }) {
  return (
    <>
      <div className="num truncate text-sm font-semibold text-white" data-testid={testId}>{value}</div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
        <div className="h-full rounded-full bg-ice transition-[width] duration-500" style={{ width: `${Math.round(Math.min(1, Math.max(0, pct ?? 0)) * 100)}%` }} />
      </div>
      <div className="num mt-0.5 text-[10px] leading-tight text-zinc-500">{limitLabel}</div>
    </>
  );
}

/**
 * The one place that shows a server's live telemetry: Players, TPS, CPU, RAM, Disk and Uptime.
 * One swipeable strip of mini chips on phones, one clean row of six on desktop. The address and status live in the header bar.
 */
export function ServerSummary({
  uptimeLabel,
  running,
  latest,
  limits,
  showTps = true,
}: {
  uptimeLabel: string;
  running: boolean;
  latest: Telemetry | null;
  limits: { cpuCores: number; ramGb: number; storageGb: number };
  /** false for proxies: they run no game loop, so there is no TPS to show */
  showTps?: boolean;
}) {
  const live = running && latest;
  const cpuMax = limits.cpuCores * 100;
  const ramMax = limits.ramGb * 1024;
  const diskMax = limits.storageGb * 1024;
  const tps = live && latest.tps != null ? latest.tps : null;
  return (
    <div data-testid="server-summary" className={`snap-tabs scroll-px-3 border-b border-line px-3 py-2 lg:grid lg:gap-2 ${showTps ? "lg:grid-cols-6" : "lg:grid-cols-5"} lg:overflow-visible lg:px-6 lg:py-3`}>
      <Chip label="Players" testId="header-players">
        <div className="num flex items-center gap-1.5 text-sm font-semibold tabular-nums text-white">
          <Users className="h-3.5 w-3.5 text-zinc-500" /> {live ? `${latest.players}${latest.maxPlayers ? ` / ${latest.maxPlayers}` : ""}` : "-"}
        </div>
      </Chip>
      {showTps && (
      <Chip label="TPS">
        <div className={cn("num text-sm font-semibold", tps === null ? "text-zinc-500" : tps >= 18 ? "text-white" : tps >= 15 ? "text-ember" : "text-red-300")} data-testid="summary-tps" title="Ticks per second. 20 is perfect, below 15 players feel lag.">
          {tps === null ? "-" : tps.toFixed(1)}
        </div>
        <div className="mt-0.5 text-[10px] text-zinc-500">20 = no lag</div>
      </Chip>
      )}
      <Chip label="CPU">
        <Gauge value={live ? `${latest.cpuPercent.toFixed(0)}%` : "-"} limitLabel={`of ${cpuMax}% (${limits.cpuCores} vCPU)`} pct={live ? latest.cpuPercent / cpuMax : null} testId="summary-cpu" />
      </Chip>
      <Chip label="RAM">
        <Gauge value={live ? `${Math.round(latest.memoryMb).toLocaleString("en-US")} MB` : "-"} limitLabel={`of ${ramMax.toLocaleString("en-US")} MB`} pct={live ? latest.memoryMb / ramMax : null} testId="summary-ram" />
      </Chip>
      <Chip label="Disk">
        <Gauge value={latest?.diskMb != null ? `${latest.diskMb.toLocaleString("en-US")} MB` : "-"} limitLabel={`of ${limits.storageGb} GB`} pct={latest?.diskMb != null ? latest.diskMb / diskMax : null} testId="summary-disk" />
      </Chip>
      <Chip label="Uptime">
        <div className="num flex items-center gap-1 text-sm font-semibold text-white"><Clock className="h-3.5 w-3.5 text-zinc-500" /> {running ? uptimeLabel : "-"}</div>
      </Chip>
    </div>
  );
}
