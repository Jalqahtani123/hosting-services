"use client";

import { Activity } from "lucide-react";
import type { Telemetry } from "@/lib/provisioner/types";
import { netRate } from "../server/hooks";
import { useT } from "@/components/i18n-provider";

/**
 * Compact network line for the Console tab. CPU, memory, disk and TPS sit in the summary strip at the top of the page and
 * the graphs live in the Resources tool, so neither is repeated here.
 */
export function LiveResources({ history, onOpen }: { history: Telemetry[]; onOpen?: () => void }) {
  const { t } = useT();
  const rate = netRate(history[history.length - 2], history[history.length - 1]);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-surface px-4 py-3" data-testid="live-network-card">
      <div className="min-w-0">
        <div className="text-xs font-semibold text-text-primary">{t("panel.net.title")}</div>
        <div className="text-[10px] text-text-secondary">{t("panel.net.sub")}</div>
      </div>
      <span className="font-mono text-sm tabular-nums text-text-primary" dir="ltr" data-testid="live-network">{rate.toFixed(1)} {t("panel.graphs.unit.kbps")}</span>
      {onOpen && (
        <button type="button" className="btn-ghost btn-sm min-h-11" onClick={onOpen} data-testid="open-resources">
          <Activity className="h-3.5 w-3.5" /> {t("panel.graphs.compact.link")}
        </button>
      )}
    </div>
  );
}
