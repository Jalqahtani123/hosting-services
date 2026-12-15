"use client";

import { useEffect } from "react";
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { TOOLS, type ToolId } from "./tools";
import { TOOL_ICONS } from "./icons";
import { pillStyle, useSlidingPill } from "./sliding-pill";

/** Mobile / tablet tool strip: horizontally scrollable, active tab scrolled into view, sliding highlight pill. */
export function ToolTabs({ tool, locks, onPick }: { tool: ToolId; locks: Record<ToolId, string | null>; onPick: (id: ToolId) => void }) {
  const { ref, box, animate } = useSlidingPill(tool);

  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[data-pill-active="true"]');
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ inline: "center", block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [tool, ref]);

  return (
    <nav aria-label="Server tool tabs" className="border-b border-white/5 lg:hidden" data-testid="tool-tabs">
      <div ref={ref as React.RefObject<HTMLDivElement>} className="relative flex gap-1 overflow-x-auto overscroll-x-contain px-3 py-2 scrollbar-thin" role="tablist">
        {box && <span aria-hidden data-testid="tool-pill" className={cn("pointer-events-none absolute rounded-lg bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/20", animate && "pill-slide")} style={pillStyle(box)} />}
        {TOOLS.map((t) => {
          const Icon = TOOL_ICONS[t.icon];
          const lock = locks[t.id];
          const active = tool === t.id;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={active}
              data-pill-active={active}
              data-testid={`tool-tab-${t.id}`}
              title={lock ?? undefined}
              onClick={() => !lock && onPick(t.id)}
              className={cn(
                "relative z-10 flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                active ? (box ? "text-white" : "bg-gradient-to-r from-indigo-500 to-violet-500 text-white") : "text-slate-300 hover:text-white",
                lock && "cursor-not-allowed opacity-40",
              )}
            >
              <Icon className="h-4 w-4" />
              {t.label}
              {lock && <Lock className="h-3 w-3" />}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
