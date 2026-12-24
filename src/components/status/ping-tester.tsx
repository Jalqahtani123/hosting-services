"use client";

import { useState } from "react";
import { Activity, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { collectDohaPings, median as medianOf } from "@/lib/ping-measure";
import { translate, type Lang } from "@/lib/i18n-dict";

function rate(ms: number) {
  if (ms < 30) return { key: "ping.rate.excellent", tone: "text-status-online" };
  if (ms < 70) return { key: "ping.rate.great", tone: "text-status-online" };
  if (ms < 120) return { key: "ping.rate.good", tone: "text-status-pending" };
  return { key: "ping.rate.high", tone: "text-status-offline" };
}

/** Measures round-trip time from this browser to the Doha panel (median of 10 requests, shared with the storefront ping chip). */
export function PingTester({ labels, lang = "en" }: { labels: { title: string; run: string; again: string; median: string; best: string; note: string }; lang?: Lang }) {
  const unit = translate(lang, "ping.ms");
  const [samples, setSamples] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  async function test() {
    setBusy(true);
    setSamples([]);
    await collectDohaPings(10, (_ms, all) => setSamples([...all]));
    setBusy(false);
  }
  const median = medianOf(samples);
  const best = samples.length ? Math.min(...samples) : null;
  const r = median !== null ? rate(median) : null;
  return (
    <div className="border-t border-text-primary/[0.08] pt-6" data-testid="ping-tester">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-medium tracking-tight text-text-primary"><Activity className="h-5 w-5 text-text-muted" /> {labels.title}</h2>
        <button className="btn-primary" disabled={busy} onClick={test}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {samples.length && !busy ? labels.again : labels.run}
        </button>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div>
          <div className="text-xs text-text-secondary">{labels.median}</div>
          <div className="text-3xl font-semibold tracking-tight tabular-nums text-text-primary">{median !== null ? <><bdi dir="ltr">{Math.round(median)}</bdi> {unit}</> : "-"}</div>
        </div>
        <div>
          <div className="text-xs text-text-secondary">{labels.best}</div>
          <div className="text-3xl font-semibold tracking-tight tabular-nums text-text-primary">{best !== null ? <><bdi dir="ltr">{Math.round(best)}</bdi> {unit}</> : "-"}</div>
        </div>
        <div className="flex items-center">
          <div className={cn("font-semibold", r?.tone ?? "text-text-secondary")} aria-live="polite">{r ? translate(lang, r.key) : translate(lang, "ping.idle")}</div>
        </div>
      </div>
      <div className="mt-3 flex h-8 items-end gap-1" aria-hidden>
        {samples.map((s, i) => (
          <div key={i} className={cn("w-full rounded-t", s < 70 ? "bg-status-online/70" : s < 120 ? "bg-status-pending/70" : "bg-status-offline/70")} style={{ height: `${Math.min(100, (s / 200) * 100)}%` }} />
        ))}
      </div>
      <p className="mt-2 text-xs text-text-secondary">{labels.note}</p>
    </div>
  );
}
