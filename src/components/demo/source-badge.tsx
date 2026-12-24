import type { DemoSource } from "@/lib/demo-sim";

export function SourceBadge({ source }: { source: DemoSource }) {
  return (
    <span className="inline-flex items-center rounded-full border border-border-subtle bg-bg-elevated px-2 py-0.5 text-[11px] font-semibold text-text-primary">
      {source}
    </span>
  );
}
