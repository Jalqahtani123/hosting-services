"use client";

import { Check, Copy } from "lucide-react";
import type { StoreNetworkMode } from "@/lib/store-types";
import { networkPill } from "@/lib/network-pill";
import { translate, type Lang } from "@/lib/i18n-dict";
import { cn } from "@/lib/utils";
import { useCopy } from "./network-showcase";

/** Hero pill: live count of online network servers plus a copy-IP button. Renders nothing without showcase data. */
export function NetworkStatusPill({ modes, lang = "en", preview, className }: { modes: StoreNetworkMode[]; lang?: Lang; preview?: boolean; className?: string }) {
  const { copied, copy } = useCopy();
  const pill = networkPill(modes);
  if (!pill) return null;
  const up = pill.state === "up";
  const label = up ? translate(lang, "net.serversOnline", { n: pill.onlineServers, total: pill.totalServers }) : translate(lang, "net.statusDown");
  return (
    <div className={cn("flex flex-wrap items-center justify-center gap-2", className)} data-testid="hero-network-status" data-state={pill.state}>
      <span className={cn("inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold", up ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-amber-500/30 bg-amber-500/10 text-amber-300")}>
        <span className="relative flex h-2.5 w-2.5 shrink-0">
          {up && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:animate-none" />}
          <span className={cn("relative inline-flex h-2.5 w-2.5 rounded-full", up ? "bg-emerald-400" : "bg-amber-400")} />
        </span>
        <span className="min-w-0 truncate tabular-nums">{label}</span>
      </span>
      {pill.address && (
        <button
          type="button"
          onClick={() => !preview && copy(pill.address!)}
          className="inline-flex min-h-11 sm:min-h-9 max-w-full items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-white/30"
          aria-label={`${translate(lang, "net.copyIp")}: ${pill.address}`}
          data-testid="hero-copy-ip"
        >
          <code className="min-w-0 truncate font-mono text-zinc-100" dir="ltr">{pill.address}</code>
          {copied === pill.address ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 shrink-0" />}
          <span className="shrink-0">{copied === pill.address ? translate(lang, "net.copied") : translate(lang, "net.copyIp")}</span>
        </button>
      )}
    </div>
  );
}
