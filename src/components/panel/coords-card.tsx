"use client";

import { useState } from "react";
import { ArrowRightLeft } from "lucide-react";
import { CopyButton } from "@/components/ui/primitives";
import { MAX_NETHER_INPUT, formatCoord, netherToOverworld, overworldToNether, parseCoord } from "@/lib/coords";
import { cn } from "@/lib/utils";
import { PanelCard } from "./tool-header";

type Mode = "toNether" | "toOverworld";

/** Nether <-> Overworld coordinate calculator. Pure maths from src/lib/coords.ts, nothing is sent anywhere. */
export function CoordsCard() {
  const [mode, setMode] = useState<Mode>("toNether");
  const [x, setX] = useState("");
  const [y, setY] = useState("");
  const [z, setZ] = useState("");
  const limit = mode === "toOverworld" ? MAX_NETHER_INPUT : undefined; // keeps the Overworld answer inside the world border
  const nx = parseCoord(x, limit);
  const nz = parseCoord(z, limit);
  const ny = y.trim() === "" ? undefined : parseCoord(y);
  const bad = (x.trim() !== "" && nx === null) || (z.trim() !== "" && nz === null) || ny === null;
  const result = nx !== null && nz !== null && ny !== null ? (mode === "toNether" ? overworldToNether(nx, nz, ny) : netherToOverworld(nx, nz, ny)) : null;
  const field = "input font-mono";

  return (
    <PanelCard className="space-y-4" >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">Nether portal calculator</h3>
        <div className="inline-flex rounded-lg border border-border-subtle bg-bg-inset shadow-[inset_0_1px_0_var(--glass-highlight)] p-0.5 text-xs" role="radiogroup" aria-label="Direction">
          {([["toNether", "Overworld → Nether"], ["toOverworld", "Nether → Overworld"]] as const).map(([id, label]) => (
            <button key={id} role="radio" aria-checked={mode === id} onClick={() => setMode(id)} className={cn("min-h-11 rounded-md px-3 font-medium transition sm:min-h-8", mode === id ? "bg-bg-elevated text-text-primary" : "text-text-secondary hover:text-text-primary")}>{label}</button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {([["X", x, setX, "x"], ["Y (optional)", y, setY, "y"], ["Z", z, setZ, "z"]] as const).map(([label, value, set, id]) => (
          <label key={id} className="block min-w-0">
            <span className="label">{label}</span>
            <input className={field} type="number" inputMode="decimal" step="any" value={value} onChange={(e) => set(e.target.value)} placeholder="0" data-testid={`coord-${id}`} />
          </label>
        ))}
      </div>
      {bad && <p className="text-xs text-status-pending">Enter plain numbers inside the world border, for example -120 or 64.</p>}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border-subtle bg-bg-inset shadow-[inset_0_1px_0_var(--glass-highlight)] px-3 py-3" aria-live="polite">
        <ArrowRightLeft className="h-4 w-4 shrink-0 text-accent-primary" />
        {result ? (
          <>
            <span className="text-xs uppercase tracking-wide text-text-secondary">{mode === "toNether" ? "Nether" : "Overworld"}</span>
            <span className="font-mono text-base font-semibold text-text-primary" data-testid="coord-result">{formatCoord(result)}</span>
            <CopyButton value={formatCoord(result)} label="Copy" />
          </>
        ) : (
          <span className="text-sm text-text-secondary">Type your X and Z to see where the portal leads.</span>
        )}
      </div>
      <p className="text-xs text-text-secondary">One block in the Nether is eight blocks in the Overworld, so the Nether is a fast way to travel. Height (Y) stays the same.</p>
    </PanelCard>
  );
}
