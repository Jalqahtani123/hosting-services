"use client";

import { useId, useState, type ReactNode } from "react";
import { HelpCircle } from "lucide-react";

/** Small “?” with a plain-English explanation; works with hover, keyboard focus and tap. */
export function HelpTip({ children, label = "What is this?" }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="relative inline-flex align-middle">
      <button
        type="button"
        className="rounded-full p-0.5 text-text-muted transition hover:text-text-primary"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      {open && (
        <span id={id} role="tooltip" className="fade-in absolute bottom-full start-1/2 z-40 mb-2 w-64 -translate-x-1/2 rounded-xl border border-border-subtle bg-bg-elevated px-3 py-2 text-xs font-normal normal-case leading-relaxed tracking-normal text-text-primary shadow-xl rtl:translate-x-1/2">
          {children}
        </span>
      )}
    </span>
  );
}
