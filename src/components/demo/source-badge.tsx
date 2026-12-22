import type { DemoSource } from "@/lib/demo-sim";

export function SourceBadge({ source }: { source: DemoSource }) {
  return (
    <span className="inline-flex items-center rounded-full border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[11px] font-semibold text-zinc-200">
      {source}
    </span>
  );
}
