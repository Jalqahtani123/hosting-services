"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

export type UptimeBar = { key: string; color: string; date: string; pct: string; note: string | null };

/** 30 day bars with hover / keyboard-focus tooltips (date in Doha time, uptime %, incident note below 99.5 %). */
export function UptimeBars({ bars, label }: { bars: UptimeBar[]; label: string }) {
  const [active, setActive] = useState<number | null>(null);
  return (
    <div className="relative flex h-9 gap-[3px]" role="group" aria-label={label} onMouseLeave={() => setActive(null)}>
      {bars.map((b, i) => (
        <button
          key={b.key}
          type="button"
          data-testid="uptime-bar"
          className={cn("relative flex-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-accent-primary coarse:after:absolute coarse:after:inset-x-0 coarse:after:-inset-y-1 coarse:after:content-['']", b.color)}
          aria-label={`${b.date}: ${b.pct}${b.note ? `, ${b.note}` : ""}`}
          onMouseEnter={() => setActive(i)}
          onFocus={() => setActive(i)}
          onBlur={() => setActive((a) => (a === i ? null : a))}
        >
          {active === i && (
            <span
              role="tooltip"
              data-testid="uptime-tooltip"
              className={cn(
                "pointer-events-none absolute bottom-full z-20 mb-2 w-max max-w-[11rem] -translate-x-1/2 rounded-lg border border-text-primary/10 bg-bg-inset px-3 py-2 text-start text-xs shadow-xl",
                i < 3 ? "left-0 translate-x-0" : i > bars.length - 4 ? "left-full -translate-x-full" : "left-1/2",
              )}
            >
              <span className="block font-semibold text-text-primary">{b.date}</span>
              <span className="block tabular-nums text-text-secondary">{b.pct}</span>
              {b.note && <span className="mt-1 block text-status-pending">{b.note}</span>}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
