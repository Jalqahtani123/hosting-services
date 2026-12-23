"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Cpu, MemoryStick, HardDrive, AlertOctagon, Check, Copy, Play, RotateCw, Terminal, ExternalLink } from "lucide-react";
import { Countdown } from "@/components/panel/grace-banner";
import { ServerBadges } from "@/components/ui/badges";
import { useAction } from "@/components/ui/use-action";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { serverPower } from "@/actions/server";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { cardAddress, quickActions } from "@/lib/dash-card";
import { cn } from "@/lib/utils";
import { TrialBadge, KeepTrialButton } from "./trial-keep";
import type { DashServer } from "./types";

const QUICK_BTN = "btn-ghost min-h-11 justify-center px-3 text-sm sm:min-h-9";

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

  const software = SOFTWARE_INFO[server.software as keyof typeof SOFTWARE_INFO]?.label ?? server.software;
  const live = server.status === "RUNNING";
  const busy = server.status === "STARTING" || server.status === "STOPPING" || server.status === "INSTALLING";
  const statusText = server.status.charAt(0) + server.status.slice(1).toLowerCase();
  const limits = [
    { icon: MemoryStick, label: "RAM", value: `${server.ramGb} GB` },
    { icon: Cpu, label: "vCPU", value: String(server.cpuCores) },
    { icon: HardDrive, label: "Disk", value: `${server.storageGb} GB` },
  ];

  return (
    <div className="card group p-4 transition-colors duration-150 border-border-strong" data-testid="server-card">
      <div className="flex items-start gap-2">
        {handle}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <Link href={`/dashboard/servers/${server.id}`} className="min-w-0">
              <span className="block truncate text-base font-medium tracking-tight text-text-primary group-hover:underline">{server.name}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-secondary">
                <span className="text-text-secondary">{software} <span className="num">{server.version}</span></span>
                {server.isExternal && <span className="text-text-secondary">External</span>}
                {server.isTrial && <TrialBadge trialEndsAt={server.trialEndsAt} />}
              </span>
            </Link>
            <span className="inline-flex shrink-0 items-center gap-2 pt-0.5 text-xs font-medium text-text-secondary" data-testid="server-status">
              <span className={cn(live ? "dot-live" : "inline-block h-1.5 w-1.5 rounded-full", !live && (busy ? "bg-status-pending" : server.status === "CRASHED" ? "bg-status-offline" : "bg-text-muted"))} aria-hidden />
              {statusText}
            </span>
          </div>

          <ServerBadges className="mt-3" source={{ billingState: server.billingState, status: server.status, dnsStatus: server.dnsStatus, subdomain: server.subdomain, port: server.port, isOwner: server.isOwner }} />
          {server.billingState === "GRACE_PERIOD" && server.graceEndsAt && (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-status-offline px-2.5 py-1.5 text-xs text-status-offline">
              <AlertOctagon className="h-3.5 w-3.5 shrink-0" />
              <span>
                Payment overdue, <Countdown to={server.graceEndsAt} className="num font-semibold" /> left before permanent deletion
              </span>
            </div>
          )}

          {server.isTrial && server.isOwner && quick && <KeepTrialButton className="mt-3 w-full" serverId={server.id} serverName={server.name} price={server.renewMinor} />}

          {address.copyable ? (
            <button
              type="button"
              onClick={copy}
              className="mt-3 flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-inset px-3 py-1.5 text-start transition-colors duration-150 hover:bg-bg-elevated sm:min-h-9"
              aria-label={`Copy address ${address.text}`}
              data-testid="copy-ip"
            >
              <code className="num min-w-0 truncate text-xs text-text-primary" dir="ltr">{address.text}</code>
              {copied ? <Check className="h-3.5 w-3.5 shrink-0 text-text-primary" /> : <Copy className="h-3.5 w-3.5 shrink-0 text-text-secondary" />}
            </button>
          ) : (
            <div className="num mt-3 truncate text-xs text-text-muted" dir="ltr" data-testid="ip-text">{address.text}</div>
          )}

          <div className="mt-3" data-testid="plan-limits">
            <div className="eyebrow mb-1">Plan limits</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {limits.map((l) => (
                <span key={l.label} className="num inline-flex items-baseline gap-1.5 text-xs">
                  <span className="font-sans text-text-secondary">{l.label}</span>
                  <span className="font-mono text-text-primary">{l.value}</span>
                </span>
              ))}
            </div>
          </div>

          {quick && (
            <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" data-testid="quick-actions">
              <Link href={`/dashboard/servers/${server.id}`} className={cn(QUICK_BTN, "col-span-2 border-border-strong text-text-primary")} data-testid="quick-open">
                <ExternalLink className="h-4 w-4" /> Open panel
              </Link>
              {can.console ? (
                <Link href={`/dashboard/servers/${server.id}`} className={QUICK_BTN} data-testid="quick-console">
                  <Terminal className="h-4 w-4" /> Console
                </Link>
              ) : (
                <span className={cn(QUICK_BTN, "cursor-not-allowed opacity-40")} aria-disabled="true" data-testid="quick-console">
                  <Terminal className="h-4 w-4" /> Console
                </span>
              )}
              {!server.isExternal && (
                <>
                  <button type="button" className={QUICK_BTN} disabled={!can.start || pending} onClick={() => run(() => serverPower(server.id, "start"))} data-testid="quick-start">
                    <Play className="h-4 w-4" /> Start
                  </button>
                  <button type="button" className={QUICK_BTN} disabled={!can.restart || pending} onClick={async () => (await confirm({ title: `Restart ${server.name}?`, body: "Players online are disconnected. To warn them first, use Smart restart in the server's Minecraft Tools.", confirmLabel: "Restart" })) && run(() => serverPower(server.id, "restart"))} data-testid="quick-restart">
                    <RotateCw className={cn("h-4 w-4", pending && "animate-spin motion-reduce:animate-none")} /> Restart
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
