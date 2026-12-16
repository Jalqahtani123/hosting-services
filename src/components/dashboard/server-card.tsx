"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Cpu, MemoryStick, HardDrive, AlertOctagon, Check, Copy, Play, RotateCw, Terminal } from "lucide-react";
import { Countdown } from "@/components/panel/grace-banner";
import { StatusBadge } from "@/components/ui/status";
import { ServerBadges } from "@/components/ui/badges";
import { useAction } from "@/components/ui/use-action";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { serverPower } from "@/actions/server";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { cardAddress, quickActions } from "@/lib/dash-card";
import { cn } from "@/lib/utils";
import type { DashServer } from "./types";

const QUICK_BTN = "btn-ghost min-h-11 flex-1 justify-center px-3 text-sm sm:min-h-9 sm:flex-none";

export function ServerCard({ server, domainSuffix, handle, quick = true }: { server: DashServer; domainSuffix: string; handle?: React.ReactNode; /** false for the drag overlay copy */ quick?: boolean }) {
  const toast = useToast();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const address = cardAddress(server, domainSuffix);
  const can = quickActions(server.status, server.billingState, server.isExternal);

  function copy() {
    const done = () => {
      setCopied(true);
      toast("success", "Address copied");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(address.text).then(done, () => toast("error", "Could not copy, select the address and copy it by hand"));
    else toast("error", "Copy is not available in this browser");
  }

  return (
    <div className="card group p-4 transition hover:border-brand/40" data-testid="server-card">
      <div className="flex items-start gap-2">
        {handle}
        <div className="min-w-0 flex-1">
          <Link href={`/dashboard/servers/${server.id}`} className="block min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold text-white group-hover:text-brand">{server.name}</span>
              <StatusBadge status={server.status} className="shrink-0" />
            </div>
            <ServerBadges className="mt-2" source={{ billingState: server.billingState, status: server.status, dnsStatus: server.dnsStatus, subdomain: server.subdomain, port: server.port, isOwner: server.isOwner }} />
            <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-400">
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
                  Payment overdue, <Countdown to={server.graceEndsAt} className="font-mono font-bold" /> left before permanent deletion
                </span>
              </div>
            )}
          </Link>

          {address.copyable ? (
            <button
              type="button"
              onClick={copy}
              className="mt-3 flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-white/10 bg-zinc-950/60 px-3 py-1.5 text-start transition hover:border-white/30 sm:min-h-9"
              aria-label={`Copy address ${address.text}`}
              data-testid="copy-ip"
            >
              <code className="min-w-0 truncate font-mono text-xs text-zinc-200" dir="ltr">{address.text}</code>
              {copied ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 shrink-0 text-zinc-400" />}
            </button>
          ) : (
            <div className="mt-3 truncate font-mono text-xs text-zinc-400" dir="ltr" data-testid="ip-text">{address.text}</div>
          )}

          {quick && (
            <div className="mt-3 flex flex-wrap items-stretch gap-2" data-testid="quick-actions">
              {can.console ? (
                <Link href={`/dashboard/servers/${server.id}`} className={cn(QUICK_BTN, "text-brand")} data-testid="quick-console">
                  <Terminal className="h-4 w-4" /> Console
                </Link>
              ) : (
                <span className={cn(QUICK_BTN, "cursor-not-allowed opacity-40")} aria-disabled="true" data-testid="quick-console">
                  <Terminal className="h-4 w-4" /> Console
                </span>
              )}
              <button type="button" className={QUICK_BTN} disabled={!can.start || pending} onClick={() => run(() => serverPower(server.id, "start"))} data-testid="quick-start">
                <Play className="h-4 w-4" /> Start
              </button>
              <button type="button" className={QUICK_BTN} disabled={!can.restart || pending} onClick={async () => (await confirm({ title: `Restart ${server.name}?`, body: "Players online are disconnected. To warn them first, use Smart restart in the server's Minecraft Tools.", confirmLabel: "Restart" })) && run(() => serverPower(server.id, "restart"))} data-testid="quick-restart">
                <RotateCw className={cn("h-4 w-4", pending && "animate-spin motion-reduce:animate-none")} /> Restart
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
