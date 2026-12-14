"use client";

import { useState } from "react";
import { Activity, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

function rate(ms: number) {
  if (ms < 30) return { label: "Excellent — perfect for PvP", tone: "text-emerald-300" };
  if (ms < 70) return { label: "Great — smooth gameplay", tone: "text-emerald-300" };
  if (ms < 120) return { label: "Good — fine for survival & SMP", tone: "text-amber-300" };
  return { label: "High — you may feel some delay", tone: "text-red-300" };
}

/** Measures round-trip time from this browser to the Doha panel (median of 10 requests). */
export function PingTester({ labels }: { labels: { title: string; run: string; again: string; median: string; best: string; note: string } }) {
  const [samples, setSamples] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  async function test() {
    setBusy(true);
    setSamples([]);
    const out: number[] = [];
    await fetch(`/api/ping?warm=${Date.now()}`, { cache: "no-store" }).catch(() => undefined);
    for (let i = 0; i < 10; i++) {
      const t0 = performance.now();
      try {
        await fetch(`/api/ping?i=${i}-${Date.now()}`, { cache: "no-store" });
        out.push(performance.now() - t0);
        setSamples([...out]);
      } catch {
        /* skip failed sample */
      }
    }
    setBusy(false);
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
  const best = sorted[0] ?? null;
  const r = median !== null ? rate(median) : null;
  return (
    <div className="card card-pad" data-testid="ping-tester">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-bold text-white"><Activity className="h-5 w-5 text-brand" /> {labels.title}</h2>
        <button className="btn-primary" disabled={busy} onClick={test}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {samples.length && !busy ? labels.again : labels.run}
        </button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-white/5 p-4">
          <div className="text-xs text-zinc-400">{labels.median}</div>
          <div className="text-3xl font-black tabular-nums text-white">{median !== null ? `${Math.round(median)} ms` : "—"}</div>
        </div>
        <div className="rounded-xl bg-white/5 p-4">
          <div className="text-xs text-zinc-400">{labels.best}</div>
          <div className="text-3xl font-black tabular-nums text-white">{best !== null ? `${Math.round(best)} ms` : "—"}</div>
        </div>
        <div className="flex items-center rounded-xl bg-white/5 p-4">
          <div className={cn("font-semibold", r?.tone ?? "text-zinc-500")} aria-live="polite">{r?.label ?? "Press the button to test"}</div>
        </div>
      </div>
      <div className="mt-3 flex h-8 items-end gap-1" aria-hidden>
        {samples.map((s, i) => (
          <div key={i} className={cn("w-full rounded-t", s < 70 ? "bg-emerald-400/70" : s < 120 ? "bg-amber-400/70" : "bg-red-400/70")} style={{ height: `${Math.min(100, (s / 200) * 100)}%` }} />
        ))}
      </div>
      <p className="mt-2 text-xs text-zinc-500">{labels.note}</p>
    </div>
  );
}
