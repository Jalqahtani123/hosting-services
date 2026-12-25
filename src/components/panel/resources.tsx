"use client";

import { LineChart } from "@/components/charts";
import type { Telemetry } from "@/lib/provisioner/types";
import { netRate } from "../server/hooks";
import { useT } from "@/components/i18n-provider";

/**
 * Compact live network chart for the Console tab. CPU, memory, disk and TPS already sit in the summary strip at the top of
 * the page, so they are deliberately not repeated here.
 */
export function LiveResources({ history }: { history: Telemetry[] }) {
  const { t } = useT();
  const net = history.map((h, i) => netRate(history[i - 1], h));
  const rate = net[net.length - 1] ?? 0;
  return (
    <div className="rounded-xl border border-border-subtle bg-bg-surface p-4" data-testid="live-network-card">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-semibold text-text-primary">{t("panel.net.title")}</span>
        <span className="font-mono text-sm tabular-nums text-text-primary" dir="ltr" data-testid="live-network">{rate.toFixed(1)} KB/s</span>
      </div>
      <LineChart values={net.length ? net : [0]} max={undefined} color="var(--status-info)" label={t("panel.net.label")} height={48} />
      <div className="text-[10px] tabular-nums text-text-secondary">{t("panel.net.sub")}</div>
    </div>
  );
}
