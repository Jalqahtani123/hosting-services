import { Server, MemoryStick } from "lucide-react";
import type { StoreCapacity } from "@/lib/store-types";
import { cn } from "@/lib/utils";
import { translate, type Lang } from "@/lib/i18n-dict";

/** "1 / 1 Hosting Spot Open • 14 GB RAM Available", or the strict full state when every spot is taken. */
export function capacityHeadline(c: StoreCapacity, lang: Lang = "en"): string {
  if (c.spotsRemaining === 0) return translate(lang, "cap.full", { used: c.spotsUsed, max: c.spotsMax });
  if (c.outOfStock) return translate(lang, "cap.out");
  return translate(lang, c.spotsMax === 1 ? "cap.open1" : "cap.open", { open: c.remainingSlots, max: c.spotsMax });
}

export function CapacityBadge({ capacity, className, lang = "en" }: { capacity: StoreCapacity; className?: string; lang?: Lang }) {
  const out = capacity.outOfStock;
  return (
    <span
      data-testid="capacity-badge"
      className={cn(
        "inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-full border px-3 py-1 text-xs font-semibold",
        out ? "border-red-500/40 bg-red-500/10 text-red-300" : "border-brand/40 bg-brand/10 text-brand",
        className,
      )}
    >
      <span className={cn("h-2 w-2 rounded-full", out ? "bg-red-400" : "animate-pulse bg-brand")} />
      {out ? (
        capacityHeadline(capacity, lang)
      ) : (
        <>
          <span className="inline-flex items-center gap-1">
            <Server className="h-3.5 w-3.5" /> {capacityHeadline(capacity, lang)}
          </span>
          <span className="opacity-50">•</span>
          <span className="inline-flex items-center gap-1">
            <MemoryStick className="h-3.5 w-3.5" /> {translate(lang, "cap.ram", { gb: capacity.remainingRamGb })}
          </span>
        </>
      )}
    </span>
  );
}
