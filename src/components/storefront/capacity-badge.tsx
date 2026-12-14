import { Server, MemoryStick } from "lucide-react";
import type { StoreCapacity } from "@/lib/store-types";
import { cn } from "@/lib/utils";

export function CapacityBadge({ capacity, className }: { capacity: StoreCapacity; className?: string }) {
  const out = capacity.outOfStock;
  return (
    <span
      className={cn(
        "inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-full border px-3 py-1 text-xs font-semibold",
        out ? "border-red-500/40 bg-red-500/10 text-red-300" : "border-brand/40 bg-brand/10 text-brand",
        className,
      )}
    >
      <span className={cn("h-2 w-2 rounded-full", out ? "bg-red-400" : "animate-pulse bg-brand")} />
      {out ? (
        "Out of Stock — Waitlist open"
      ) : (
        <>
          <span className="inline-flex items-center gap-1">
            <Server className="h-3.5 w-3.5" /> {capacity.remainingSlots} / {capacity.maxSlots} Server Slots Open
          </span>
          <span className="opacity-50">•</span>
          <span className="inline-flex items-center gap-1">
            <MemoryStick className="h-3.5 w-3.5" /> {capacity.remainingRamGb} GB RAM Available
          </span>
        </>
      )}
    </span>
  );
}
