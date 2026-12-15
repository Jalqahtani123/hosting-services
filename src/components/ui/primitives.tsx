"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useToast } from "./toast";
import { createPortal } from "react-dom";
import { Check, Copy, X } from "lucide-react";
import { cn } from "@/lib/utils";

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-3 select-none", disabled && "opacity-50")}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn("relative h-6 w-11 shrink-0 rounded-full transition", checked ? "bg-brand" : "bg-zinc-700")}
      >
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "left-[22px]" : "left-0.5")} />
      </button>
      {label && <span className="text-sm text-zinc-200">{label}</span>}
    </label>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  suffix,
  disabled,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  suffix?: string;
  disabled?: boolean;
}) {
  return (
    <div className={cn(disabled && "opacity-50")}>
      <div className="mb-1 flex items-center justify-between">
        <span className="label !mb-0">{label}</span>
        <span className="font-mono text-sm font-semibold text-white">
          {value}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        className="w-full"
        min={min}
        max={Math.max(min, max)}
        step={step}
        value={Math.min(Math.max(value, min), Math.max(min, max))}
        disabled={disabled || max < min}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
      />
      <div className="flex justify-between text-[10px] text-zinc-500">
        <span>
          {min}
          {suffix}
        </span>
        <span>
          {Math.max(min, max)}
          {suffix}
        </span>
      </div>
    </div>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keeps Tab / Shift+Tab inside `box`, focuses the first field on open and restores focus on close. */
function useFocusTrap(open: boolean, box: React.RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => {
      const el = box.current;
      if (!el || el.contains(document.activeElement)) return;
      const first = el.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), textarea, select") ?? el.querySelector<HTMLElement>(FOCUSABLE);
      first?.focus();
    }, 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [open, box, onClose]);
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const [mounted, setMounted] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setMounted(true), []);
  useFocusTrap(open, box, onClose);
  if (!open || !mounted) return null;
  return createPortal(
    <div className="fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div
        ref={box}
        role="dialog"
        aria-modal
        aria-label={title}
        className={cn("modal-in card max-h-[90vh] w-full overflow-y-auto bg-zinc-900 p-6 shadow-2xl scrollbar-thin", wide ? "max-w-3xl" : "max-w-lg")}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="min-w-0 text-lg font-bold text-white">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-1 hover:bg-white/10" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  const box = useRef<HTMLElement>(null);
  useEffect(() => setMounted(true), []);
  useFocusTrap(open, box, onClose);
  if (!mounted) return null;
  return createPortal(
    <div className={cn("fixed inset-0 z-50 overflow-hidden", open ? "pointer-events-auto" : "pointer-events-none")}>
      <div className={cn("absolute inset-0 bg-black/60 transition-opacity", open ? "opacity-100" : "opacity-0")} onClick={onClose} />
      <aside
        ref={box}
        role="dialog"
        aria-modal={open}
        aria-hidden={!open}
        className={cn(
          "absolute right-0 top-0 flex h-full w-full max-w-xl flex-col border-l border-white/10 bg-zinc-950 shadow-2xl transition-[transform,visibility] duration-300 motion-reduce:transition-none",
          open ? "visible translate-x-0" : "invisible translate-x-full",
        )}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="text-lg font-bold text-white">{title}</div>
          <button onClick={onClose} className="rounded-lg p-1 hover:bg-white/10" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 scrollbar-thin">{open && children}</div>
      </aside>
    </div>,
    document.body,
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex max-w-full min-w-0 gap-1 overflow-x-auto rounded-xl border border-white/10 bg-zinc-900/60 p-1 scrollbar-thin">
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            "whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition",
            value === t.id ? "bg-brand text-zinc-950" : "text-zinc-300 hover:bg-white/5",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function CopyButton({ value, label }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  const toast = useToast();
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast("success", `Copied ${label && label.length < 24 ? label.toLowerCase() : value.length > 40 ? "to clipboard" : value}`);
        } catch {
          toast("error", "Couldn't copy, select the text and copy it manually");
        }
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-xs text-zinc-100 transition hover:bg-white/10"
      title="Copy to clipboard"
      aria-label={`Copy ${label ?? value}`}
    >
      <span className="truncate">{label ?? value}</span>
      <span className="relative h-3.5 w-3.5 shrink-0">
        <Copy className={cn("absolute inset-0 h-3.5 w-3.5 opacity-60 transition duration-200", done && "scale-50 opacity-0")} />
        <Check className={cn("absolute inset-0 h-3.5 w-3.5 text-brand transition duration-200", done ? "scale-100 opacity-100" : "scale-50 opacity-0")} />
      </span>
    </button>
  );
}

export function ProgressBar({ value, max, tone = "brand" }: { value: number; max: number; tone?: "brand" | "accent" | "warn" }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const color = pct > 90 ? "bg-red-500" : tone === "accent" ? "bg-accent" : tone === "warn" ? "bg-amber-500" : "bg-brand";
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
      <div className={cn("h-full rounded-full transition-all", color)} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function EmptyState({ icon, title, children, action, testId }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 px-6 py-10 text-center">
      {icon && <div className="mb-3 text-zinc-500">{icon}</div>}
      <div className="font-semibold text-zinc-200">{title}</div>
      {children && <div className="mt-1 max-w-md text-sm text-zinc-400">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}
