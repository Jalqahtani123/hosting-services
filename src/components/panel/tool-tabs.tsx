"use client";

import { useEffect } from "react";
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { FadeScroller } from "@/components/ui/fade-scroller";
import { TOOLS, toolLabel, type ToolDef, type ToolId } from "./tools";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";
import { TOOL_ICONS } from "./icons";
import { pillStyle, useSlidingPill } from "./sliding-pill";

/** Mobile / tablet tool strip: a snapping row of pills that never clips, active tab scrolled into view, sliding fill with an underline. */
export function ToolTabs({ tool, locks, onPick, tools = TOOLS }: { tool: ToolId; locks: Record<ToolId, string | null>; onPick: (id: ToolId) => void; tools?: ToolDef[] }) {
  const { t, lang } = useT();
  const { ref, box, animate } = useSlidingPill(tool);

  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[data-pill-active="true"]');
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ inline: "center", block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [tool, ref]);

  return (
    <nav aria-label={t("panel.tabsNav")} className="border-b border-border-subtle lg:hidden" data-testid="tool-tabs">
      <FadeScroller innerRef={ref} className="snap-tabs relative scroll-px-4 px-3 py-1.5" role="tablist">
        {box && <span aria-hidden data-testid="tool-pill" className={cn("pointer-events-none absolute rounded-lg bg-bg-elevated shadow-[inset_0_-2px_0_var(--accent)]", animate && "pill-slide")} style={pillStyle(box)} />}
        {tools.map((d) => {
          const Icon = TOOL_ICONS[d.icon];
          const lock = locks[d.id];
          const active = tool === d.id;
          return (
            <button
              key={d.id}
              role="tab"
              aria-selected={active}
              data-pill-active={active}
              data-testid={`tool-tab-${d.id}`}
              title={lock ? localizeMessage(lang, lock) : undefined}
              onClick={() => !lock && onPick(d.id)}
              className={cn(
                "tab-pill z-10 aria-selected:bg-transparent! aria-selected:shadow-none!",
                active && "text-text-primary",
                lock && "cursor-not-allowed opacity-40",
              )}
            >
              <Icon className="h-4 w-4" />
              {toolLabel(t, d)}
              {lock && <Lock className="h-3 w-3" />}
            </button>
          );
        })}
      </FadeScroller>
    </nav>
  );
}
