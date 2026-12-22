import type { DemoSource } from "@/lib/demo-sim";

export function SourceBadge({ source }: { source: DemoSource }) {
  return (
    <span className="inline-flex items-center rounded-full border border-indigo-300/25 bg-indigo-400/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-100">
      {source}
    </span>
  );
}
