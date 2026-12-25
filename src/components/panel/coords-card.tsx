"use client";

import { useState } from "react";
import { ArrowRightLeft } from "lucide-react";
import { CopyButton } from "@/components/ui/primitives";
import { MAX_NETHER_INPUT, formatCoord, netherToOverworld, overworldToNether, parseCoord } from "@/lib/coords";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import { PanelCard } from "./tool-header";

type Mode = "toNether" | "toOverworld";

/** Nether <-> Overworld coordinate calculator. Pure maths from src/lib/coords.ts, nothing is sent anywhere. */
export function CoordsCard() {
  const { t } = useT();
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
        <h3 className="font-semibold text-text-primary">{t("panel.tools.coords.title")}</h3>
        <div className="inline-flex rounded-lg border border-border-subtle bg-bg-inset shadow-[inset_0_1px_0_var(--glass-highlight)] p-0.5 text-xs" role="radiogroup" aria-label={t("panel.tools.coords.direction")}>
          {(["toNether", "toOverworld"] as const).map((id) => (
            <button key={id} role="radio" aria-checked={mode === id} onClick={() => setMode(id)} className={cn("min-h-11 rounded-md px-3 font-medium transition sm:min-h-8", mode === id ? "bg-bg-elevated text-text-primary" : "text-text-secondary hover:text-text-primary")}>{t(`panel.tools.coords.${id}`)}</button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {([["X", x, setX, "x"], [t("panel.tools.coords.yOpt"), y, setY, "y"], ["Z", z, setZ, "z"]] as const).map(([label, value, set, id]) => (
          <label key={id} className="block min-w-0">
            <span className="label">{label}</span>
            <input dir="ltr" className={field} type="number" inputMode="decimal" step="any" value={value} onChange={(e) => set(e.target.value)} placeholder="0" data-testid={`coord-${id}`} />
          </label>
        ))}
      </div>
      {bad && <p className="text-xs text-status-pending">{t("panel.tools.coords.bad")}</p>}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border-subtle bg-bg-inset shadow-[inset_0_1px_0_var(--glass-highlight)] px-3 py-3" aria-live="polite">
        <ArrowRightLeft className="h-4 w-4 shrink-0 text-accent-fg" />
        {result ? (
          <>
            <span className="text-xs uppercase tracking-wide text-text-secondary">{mode === "toNether" ? t("panel.tools.coords.nether") : t("panel.tools.coords.overworld")}</span>
            <span dir="ltr" className="font-mono text-base font-semibold text-text-primary" data-testid="coord-result">{formatCoord(result)}</span>
            <CopyButton value={formatCoord(result)} label={t("panel.tools.coords.copy")} />
          </>
        ) : (
          <span className="text-sm text-text-secondary">{t("panel.tools.coords.hint")}</span>
        )}
      </div>
      <p className="text-xs text-text-secondary">{t("panel.tools.coords.note")}</p>
    </PanelCard>
  );
}
