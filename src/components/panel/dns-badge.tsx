"use client";

import { Globe, AlertTriangle, RefreshCw } from "lucide-react";
import { HelpTip } from "@/components/ui/help-tip";
import { useAction } from "@/components/ui/use-action";
import { resyncDns } from "@/actions/admin/servers";
import { cn } from "@/lib/utils";
import { dnsBadgeModel } from "@/lib/dns-badge";
import type { CtrlServer } from "../server/types";

/** "DNS Live" / neutral "automation off" note / error, plus a Re-sync button for staff. */
export function DnsBadge({ server, isStaff }: { server: CtrlServer; isStaff: boolean }) {
  const { run, pending } = useAction();
  if (!server.subdomain) {
    return (
      <span className="badge border border-white/15 bg-white/[0.08] text-zinc-300" title="Players join with the numeric IP and port">
        <Globe className="h-3 w-3" /> Port {server.port ?? "-"} open
      </span>
    );
  }
  const m = dnsBadgeModel({ status: server.dnsStatus, error: server.dnsError, syncing: pending, isStaff });
  const style =
    m.tone === "live"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
      : m.tone === "error"
        ? "border-red-500/30 bg-red-500/10 text-red-300"
        : m.tone === "syncing"
          ? "border-white/15 bg-white/[0.08] text-zinc-300"
          : "border-line bg-white/5 text-zinc-300";
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <span className={cn("badge border whitespace-nowrap", style)} title={m.title} data-testid="dns-badge" data-tone={m.tone}>
        {m.tone === "live" ? <span className="h-1.5 w-1.5 animate-pulse motion-reduce:animate-none rounded-full bg-current" /> : m.tone === "error" ? <AlertTriangle className="h-3 w-3 shrink-0" /> : m.tone === "syncing" ? <RefreshCw className="h-3 w-3 shrink-0 animate-spin" /> : <Globe className="h-3 w-3 shrink-0" />}
        <span>{m.label}</span>
      </span>
      <HelpTip label="What is the DNS badge?">Your friendly address (like <b>yourserver.example.com</b>) is set up with two DNS records. The <b>A record</b> points the name at our server, and the <b>SRV record</b> tells Minecraft which port to use, so players type just the name, without a port number. “Live” means both records are active.</HelpTip>
      {isStaff && (
        <button className="rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-white" disabled={pending} onClick={() => run(() => resyncDns(server.id))} title="Re-sync DNS (A + SRV)" aria-label="Re-sync DNS">
          <RefreshCw className={cn("h-3.5 w-3.5", pending && "animate-spin")} />
        </button>
      )}
    </span>
  );
}
