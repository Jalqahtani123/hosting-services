"use client";

import { Globe, AlertTriangle, RefreshCw } from "lucide-react";
import { HelpTip } from "@/components/ui/help-tip";
import { useAction } from "@/components/ui/use-action";
import { resyncDns } from "@/actions/admin/servers";
import { cn } from "@/lib/utils";
import type { CtrlServer } from "../server/types";

/** "Live • DNS Active" / setup hint, plus a Re-sync button for staff. */
export function DnsBadge({ server, isStaff }: { server: CtrlServer; isStaff: boolean }) {
  const { run, pending } = useAction();
  if (!server.subdomain) {
    return (
      <span className="badge border border-sky-500/30 bg-sky-500/10 text-sky-300" title="Players join with the numeric IP and port">
        <Globe className="h-3 w-3" /> Port {server.port ?? "—"} open
      </span>
    );
  }
  const state = server.dnsStatus;
  const style =
    state === "ACTIVE"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
      : state === "ERROR"
        ? "border-red-500/30 bg-red-500/10 text-red-300"
        : "border-amber-500/30 bg-amber-500/10 text-amber-300";
  const label =
    state === "ACTIVE" ? "Live • DNS Active" : state === "ERROR" ? "DNS error" : isStaff ? "DNS not automated — set CLOUDFLARE_API_TOKEN" : "Subdomain pending — use the numeric IP";
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn("badge border", style)} title={server.dnsError ?? (state === "ACTIVE" ? "A + SRV records are live on Cloudflare" : undefined)} data-testid="dns-badge">
        {state === "ACTIVE" ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" /> : state === "ERROR" ? <AlertTriangle className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
        {label}
      </span>
      <HelpTip label="What is the DNS badge?">Your friendly address (like <b>yourserver.example.com</b>) is set up with two DNS records. The <b>A record</b> points the name at our server, and the <b>SRV record</b> tells Minecraft which port to use — so players type just the name, without a port number. “Live” means both records are active.</HelpTip>
      {isStaff && (
        <button className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white" disabled={pending} onClick={() => run(() => resyncDns(server.id))} title="Re-sync DNS (A + SRV)" aria-label="Re-sync DNS">
          <RefreshCw className={cn("h-3.5 w-3.5", pending && "animate-spin")} />
        </button>
      )}
    </span>
  );
}
