import { cn } from "@/lib/utils";

/** The DriftPVP emblem (public/driftpvp-logo.svg). Transparent background, so it sits directly on the page. */
export function BrandMark({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/driftpvp-logo.svg" alt="" width={512} height={430} decoding="async" className={cn("h-9 w-auto shrink-0 select-none", className)} draggable={false} />
  );
}
