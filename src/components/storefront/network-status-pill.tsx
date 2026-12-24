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
    <div className={cn("flex flex-wrap items-center gap-2", className)} data-testid="hero-network-status" data-state={pill.state}>
      <span className={cn("pill-sand inline-flex min-h-9 max-w-full items-center gap-2 px-3.5 text-sm font-semibold", up ? "text-text-primary" : "text-status-pending")}>
        <span className={up ? "dot-live shrink-0" : "inline-block h-2 w-2 shrink-0 rounded-full bg-status-pending"} />
        <span className="min-w-0 truncate tabular-nums">{label}</span>
      </span>
      {pill.address && (
        <button
          type="button"
          onClick={() => !preview && copy(pill.address!)}
          className="btn-sand-ghost min-h-11 max-w-full rounded-full px-3.5 py-1.5 text-xs sm:min-h-9"
          aria-label={`${translate(lang, "net.copyIp")}: ${pill.address}`}
          data-testid="hero-copy-ip"
        >
          <code className="num min-w-0 truncate text-text-primary" dir="ltr">{pill.address}</code>
          {copied === pill.address ? <Check className="h-3.5 w-3.5 shrink-0 text-text-secondary" /> : <Copy className="h-3.5 w-3.5 shrink-0" />}
          <span className="shrink-0">{copied === pill.address ? translate(lang, "net.copied") : translate(lang, "net.copyIp")}</span>
        </button>
      )}
    </div>
  );
}
