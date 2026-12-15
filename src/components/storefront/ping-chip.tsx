"use client";

import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import { measureDohaPing } from "@/lib/ping-measure";
import { translate, type Lang } from "@/lib/i18n-dict";
import { cn } from "@/lib/utils";

/** "Your ping to Doha: 12 ms" — measured in the browser after mount (nothing is rendered on the server). */
export function PingChip({ lang, className }: { lang: Lang; className?: string }) {
  const [ms, setMs] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void measureDohaPing().then((v) => alive && setMs(v));
    return () => {
      alive = false;
    };
  }, []);
  if (ms === null) return null;
  const tone = ms === undefined ? "text-zinc-400" : ms < 70 ? "text-emerald-300" : ms < 120 ? "text-amber-300" : "text-red-300";
  return (
    <span data-testid="ping-chip" className={cn("inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs", className)} aria-live="polite">
      <Activity className={cn("h-3.5 w-3.5", tone)} />
      <span className="text-zinc-300">{translate(lang, "ping.chip")}</span>
      <span className={cn("font-semibold tabular-nums", tone)}>{ms === undefined ? "…" : `${Math.round(ms)} ${translate(lang, "ping.ms")}`}</span>
    </span>
  );
}
