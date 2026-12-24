"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Lock, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFocusTrap } from "@/components/ui/primitives";
import { PALETTE_TRIGGER_SELECTOR, useRestorePaletteFocus } from "@/components/ui/restore-focus";
import { TOOLS, type ToolDef, type ToolId } from "./tools";
import { TOOL_ICONS } from "./icons";

export function CommandPalette({ open, onClose, onPick, locks, tools = TOOLS }: { open: boolean; onClose: () => void; onPick: (id: ToolId) => void; locks: Record<ToolId, string | null>; tools?: ToolDef[] }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    return tools.filter((t) => !s || t.label.toLowerCase().includes(s) || t.keywords.includes(s));
  }, [q, tools]);
  useEffect(() => {
    if (open) {
      setQ("");
      setI(0);
      requestAnimationFrame(() => input.current?.focus());
    }
  }, [open]);
  useFocusTrap(open, box, onClose);
  useRestorePaletteFocus(open, [PALETTE_TRIGGER_SELECTOR, 'button[aria-label="Open server menu"]']);
  if (!open) return null;
  const pick = (id: ToolId) => {
    if (locks[id]) return;
    onPick(id);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-bg-canvas/80 p-4 pt-[12vh]" onMouseDown={onClose}>
      <div ref={box} role="dialog" aria-modal="true" aria-label="Search server tools" className="modal-in lg-sheet w-full max-w-lg overflow-hidden glass-elevated" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-border-subtle px-4">
          <Search className="h-4 w-4 text-text-secondary" />
          <input
            ref={input}
            className="w-full bg-transparent py-3 text-sm text-text-primary outline-none placeholder:text-text-secondary"
            placeholder="Search tools… (e.g. whitelist, world, java)"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setI(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setI((x) => Math.min(results.length - 1, x + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setI((x) => Math.max(0, x - 1));
              } else if (e.key === "Enter" && results[i]) {
                e.preventDefault();
                pick(results[i].id);
              }
            }}
          />
          <kbd className="rounded border border-border-subtle px-1.5 text-[10px] text-text-secondary">ESC</kbd>
        </div>
        <ul className="max-h-80 overflow-y-auto p-2 scrollbar-thin">
          {results.map((t, idx) => {
            const Icon = TOOL_ICONS[t.icon];
            const lock = locks[t.id];
            return (
              <li key={t.id}>
                <button
                  onMouseEnter={() => setI(idx)}
                  onClick={() => pick(t.id)}
                  className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2 text-start text-sm", idx === i ? "bg-bg-elevated text-text-primary" : "text-text-secondary", lock && "opacity-50")}
                >
                  <Icon className="h-4 w-4 text-accent-primary" />
                  <span className="flex-1">{t.label}</span>
                  {lock ? <Lock className="h-3.5 w-3.5" /> : <span className="text-[10px] uppercase text-text-secondary">{t.group}</span>}
                </button>
              </li>
            );
          })}
          {!results.length && <li className="px-3 py-6 text-center text-sm text-text-secondary">No tool matches “{q}”.</li>}
        </ul>
      </div>
    </div>
  );
}
