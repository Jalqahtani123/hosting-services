"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Lock, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { TOOLS, type ToolId } from "./tools";
import { TOOL_ICONS } from "./icons";

export function CommandPalette({ open, onClose, onPick, locks }: { open: boolean; onClose: () => void; onPick: (id: ToolId) => void; locks: Record<ToolId, string | null> }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    return TOOLS.filter((t) => !s || t.label.toLowerCase().includes(s) || t.keywords.includes(s));
  }, [q]);
  useEffect(() => {
    if (open) {
      setQ("");
      setI(0);
      requestAnimationFrame(() => input.current?.focus());
    }
  }, [open]);
  if (!open) return null;
  const pick = (id: ToolId) => {
    if (locks[id]) return;
    onPick(id);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 p-4 pt-[12vh] backdrop-blur-sm" onMouseDown={onClose}>
      <div role="dialog" aria-label="Search server tools" className="w-full max-w-lg overflow-hidden rounded-2xl border border-indigo-400/20 bg-[#121530] shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-white/10 px-4">
          <Search className="h-4 w-4 text-slate-500" />
          <input
            ref={input}
            className="w-full bg-transparent py-3 text-sm text-white outline-none placeholder:text-slate-500"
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
              } else if (e.key === "Enter" && results[i]) pick(results[i].id);
              else if (e.key === "Escape") onClose();
            }}
          />
          <kbd className="rounded border border-white/10 px-1.5 text-[10px] text-slate-400">ESC</kbd>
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
                  className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm", idx === i ? "bg-indigo-500/20 text-white" : "text-slate-300", lock && "opacity-50")}
                >
                  <Icon className="h-4 w-4 text-indigo-300" />
                  <span className="flex-1">{t.label}</span>
                  {lock ? <Lock className="h-3.5 w-3.5" /> : <span className="text-[10px] uppercase text-slate-500">{t.group}</span>}
                </button>
              </li>
            );
          })}
          {!results.length && <li className="px-3 py-6 text-center text-sm text-slate-500">No tool matches “{q}”.</li>}
        </ul>
      </div>
    </div>
  );
}
