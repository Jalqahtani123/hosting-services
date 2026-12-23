"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { netherCalc, type NetherMode } from "@/lib/demo-sim";
import { MAX_COORD, MAX_NETHER_INPUT, parseCoord } from "@/lib/coords";
import { translate, type Lang } from "@/lib/i18n-dict";

/**
 * Overworld <-> Nether converter shared by the landing page and the /demo Minecraft Tools tab (same maths from
 * src/lib/coords.ts via netherCalc, same defaults). Pure browser state, nothing is sent anywhere.
 */
export function NetherConverter({ lang = "en", resultTestId = "demo-nether-out" }: { lang?: Lang; resultTestId?: string }) {
  const tr = (k: string) => translate(lang, k);
  const [mode, setMode] = useState<NetherMode>("toNether");
  const [x, setX] = useState("1200");
  const [z, setZ] = useState("-800");
  const out = netherCalc(mode, x, z);
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label={tr("demo.nether.direction")} className="grid grid-cols-2 gap-1 rounded-lg border border-border-subtle bg-bg-inset p-1 text-xs font-semibold sf:border sf:border-amber-300/15 sf:bg-amber-400/[0.05]">
        {([["toNether", "demo.nether.toNether"], ["toOverworld", "demo.nether.toOverworld"]] as const).map(([v, key]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={mode === v}
            onClick={() => setMode(v)}
            className={cn(
              "min-h-11 rounded-md px-2 transition motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-primary sm:min-h-10",
              mode === v ? "bg-accent-muted text-accent-hover sf:border sf:border-amber-300/30 sf:bg-amber-400/[0.14] sf:text-amber-50" : "text-text-secondary hover:text-text-primary sf:border sf:border-transparent sf:hover:bg-amber-400/[0.08] sf:hover:text-amber-100",
            )}
          >
            {tr(key)}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {([["X", x, setX], ["Z", z, setZ]] as const).map(([k, v, set]) => (
          <label key={k} className="block min-w-0">
            <span className="label">{k}</span>
            <input className="input num w-full" inputMode="numeric" dir="ltr" value={v} onChange={(e) => set(e.target.value)} aria-invalid={parseCoord(v, mode === "toNether" ? MAX_COORD : MAX_NETHER_INPUT) === null} />
          </label>
        ))}
      </div>
      <div className="card-2 flex items-center justify-between gap-3 px-3.5 py-3" role="status">
        <span className="eyebrow">{mode === "toNether" ? tr("demo.nether.nether") : tr("demo.nether.overworld")}</span>
        <span className="num min-w-0 break-all text-lg font-semibold text-accent-primary" dir="ltr" data-testid={resultTestId}>{out ?? tr("demo.nether.invalid")}</span>
      </div>
    </div>
  );
}
