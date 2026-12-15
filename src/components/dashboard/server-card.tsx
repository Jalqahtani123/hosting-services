import Link from "next/link";
import { Cpu, MemoryStick, HardDrive, AlertOctagon } from "lucide-react";
import { Countdown } from "@/components/panel/grace-banner";
import { StatusBadge } from "@/components/ui/status";
import { ServerBadges } from "@/components/ui/badges";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import type { DashServer } from "./types";

export function ServerCard({ server, domainSuffix, handle }: { server: DashServer; domainSuffix: string; handle?: React.ReactNode }) {
  const address = server.subdomain ? `${server.subdomain}.${domainSuffix}` : server.numericIp ? server.port && server.port !== 25565 ? `${server.numericIp}:${server.port}` : server.numericIp : "—";
  return (
    <div className="card group flex items-start gap-2 p-4 transition hover:border-brand/40">
      {handle}
      <Link href={`/dashboard/servers/${server.id}`} className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-semibold text-white group-hover:text-brand">{server.name}</span>
          <StatusBadge status={server.status} />
        </div>
        <div className="mt-1 truncate font-mono text-xs text-zinc-400">{address}</div>
        <ServerBadges className="mt-2" source={{ billingState: server.billingState, status: server.status, dnsStatus: server.dnsStatus, subdomain: server.subdomain, port: server.port, isOwner: server.isOwner }} />
        <div className="mt-3 flex flex-wrap gap-3 text-xs text-zinc-400">
          <span className="inline-flex items-center gap-1"><MemoryStick className="h-3.5 w-3.5" />{server.ramGb} GB</span>
          <span className="inline-flex items-center gap-1"><Cpu className="h-3.5 w-3.5" />{server.cpuCores} vCPU</span>
          <span className="inline-flex items-center gap-1"><HardDrive className="h-3.5 w-3.5" />{server.storageGb} GB</span>
          <span>{SOFTWARE_INFO[server.software as keyof typeof SOFTWARE_INFO]?.label ?? server.software} {server.version}</span>
          {server.isExternal && <span className="badge bg-white/10 text-zinc-300">External</span>}
        </div>
        {server.billingState === "GRACE_PERIOD" && server.graceEndsAt && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-200">
            <AlertOctagon className="h-3.5 w-3.5 shrink-0" />
            <span>
              Payment overdue — <Countdown to={server.graceEndsAt} className="font-mono font-bold" /> left before permanent deletion
            </span>
          </div>
        )}
      </Link>
    </div>
  );
}
