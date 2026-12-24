import { Server, MemoryStick } from "lucide-react";
import type { StoreCapacity } from "@/lib/store-types";
import { cn } from "@/lib/utils";
import { translate, type Lang } from "@/lib/i18n-dict";

/** "1 / 1 Hosting Spot Open • 14 GB RAM Available", or the strict full state when every spot is taken. */
export function capacityHeadline(c: StoreCapacity, lang: Lang = "en"): string {
  // with no spot limit configured there is no meaningful "used/max" ratio, so never print "2/0" or "Occupied"
  if (c.spotsRemaining === 0) return c.spotsMax <= 0 ? translate(lang, "cap.fullNoMax") : translate(lang, "cap.full", { used: c.spotsUsed, max: c.spotsMax });
  if (c.outOfStock) return translate(lang, "cap.out");
  return translate(lang, c.spotsMax === 1 ? "cap.open1" : "cap.open", { open: c.remainingSlots, max: c.spotsMax });
}

/** Status-page line: open spots, or the full state without a ratio when no spot limit is set. */
export function spotsStatusLine(spots: { max: number; used: number; remaining: number }, lang: Lang = "en"): string {
  if (spots.remaining > 0) return translate(lang, "status.spotsOpen", { open: spots.remaining, max: spots.max });
  return spots.max <= 0 ? translate(lang, "status.spotsFullNoMax") : translate(lang, "status.spotsFull", { used: spots.used, max: spots.max });
}

/** "2 of 10 in use", or just "2 in use" when there is no limit to compare against. */
export function inUseLine(used: number, max: number, unit: string, lang: Lang = "en"): string {
  return max <= 0 ? translate(lang, "cap.usedOnly", { used, unit }) : translate(lang, "cap.inUse", { used, max, unit });
}

export function CapacityBadge({ capacity, className, lang = "en" }: { capacity: StoreCapacity; className?: string; lang?: Lang }) {
  const out = capacity.outOfStock;
  return (
    <span
      data-testid="capacity-badge"
      data-tone={out ? "danger" : undefined}
      className={cn("pill-sand inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 text-xs font-medium", out ? "text-status-offline" : "text-text-primary", className)}
    >
      <span className={cn("h-2 w-2 shrink-0 rounded-full", out ? "bg-status-offline" : "bg-status-online")} />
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
