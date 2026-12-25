"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useToast } from "./toast";
import { createPortal } from "react-dom";
import { Check, Copy, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppScope } from "./app-scope";
import { FadeScroller } from "./fade-scroller";
import { useT } from "@/components/i18n-provider";

/** A switch always needs an accessible name: pass a visible `label` (wired via aria-labelledby) and/or an `ariaLabel`. */
export type ToggleName = { label: ReactNode; ariaLabel?: string } | { label?: ReactNode; ariaLabel: string };

export function Toggle({ checked, onChange, label, disabled, ariaLabel }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean } & ToggleName) {
  const labelId = useId();
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-3 select-none", disabled && "opacity-50")}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        aria-labelledby={!ariaLabel && label ? labelId : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn("glass-switch touch-target relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150", checked ? "bg-accent-primary" : "bg-border-strong")}
      >
        <span className={cn("glass-switch-thumb absolute start-0.5 top-0.5 h-5 w-5 rounded-full", checked ? "translate-x-5 bg-accent-text rtl:-translate-x-5" : "bg-text-primary/80")} />
      </button>
      {label && <span id={labelId} className="text-sm text-text-primary">{label}</span>}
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
        <span className="num text-sm font-semibold text-text-primary">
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
      <div className="num flex justify-between text-[10px] text-text-muted">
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

const FOCUS_RETRY_MS = 500;

/** Keeps Tab / Shift+Tab inside `box`, focuses the first field on open and restores focus on close. */
export function useFocusTrap(open: boolean, box: React.RefObject<HTMLElement | null>, onClose: () => void) {
  // onClose is read through a ref: a new callback identity on every parent render must not re-run the effect (its cleanup would steal focus back to the opener).
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    // Known limitation: an always-mounted modal with an autoFocus child (prompt dialog) has already moved focus by the time this effect runs, so `previous` is that child, not the real opener.
    const active = document.activeElement as HTMLElement | null;
    const previous = active && active !== document.body ? active : null;
    // Ancestors are captured now: once the opener is unmounted its parent chain is detached and cannot be walked any more.
    const ancestors: HTMLElement[] = [];
    for (let n = previous?.parentElement ?? null; n && n !== document.body; n = n.parentElement) ancestors.push(n);
    // Focus-in is retried for up to FOCUS_RETRY_MS: a Drawer is still visibility:hidden for its first ~80ms (focus() silently fails on it).
    // It stops as soon as focus is inside the box (so it never steals focus the user already moved there) and is cancelled on close/unmount.
    const started = Date.now();
    let t: ReturnType<typeof setTimeout> | undefined;
    const focusIn = () => {
      const el = box.current;
      if (el?.contains(document.activeElement)) return;
      // box.current can still be null on the first ticks (Modal renders its portal only after mount): keep retrying instead of giving up.
      const first = el?.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), textarea, select") ?? el?.querySelector<HTMLElement>(FOCUSABLE);
      first?.focus();
      if (!el?.contains(document.activeElement) && Date.now() - started < FOCUS_RETRY_MS) t = setTimeout(focusIn, 16);
    };
    t = setTimeout(focusIn, 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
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
      try {
        // Opener gone (menu item that unmounted, deleted row): fall back to the nearest still-connected focusable ancestor, else leave focus alone.
        const target = previous?.isConnected ? previous : ancestors.find((n) => n.isConnected && n.matches(`${FOCUSABLE}, [tabindex]`));
        if (target) target.focus();
        else if (box.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur(); // no restore target: never leave focus inside the now closed (aria-hidden) box, and never force it to <body>
      } catch {
        /* focus restore is best-effort */
      }
    };
  }, [open, box]);
}

export const MODAL_BACKDROP_CLASS = "glass-backdrop fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4";
export const MODAL_PANEL_CLASS = "glass-sheet max-h-[90dvh] w-full overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6 scrollbar-thin";

/** `backdropClassName` / `panelClassName` are merged after the defaults, so one caller can restyle its own modal only. `storefront` opts the portaled root into the public-site accent scope (the portal sits outside any page wrapper). `dir` / `lang` re-apply the page direction on the portaled root; `closeLabel` names the close button (default "Close"). */
export function Modal({ open, onClose, title, children, wide, backdropClassName, panelClassName, storefront, dir, lang, closeLabel }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; backdropClassName?: string; panelClassName?: string; storefront?: boolean; dir?: "ltr" | "rtl"; lang?: string; closeLabel?: string }) {
  const [mounted, setMounted] = useState(false);
  const appScope = useAppScope() && !storefront;
  const i18n = useT();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setMounted(true), []);
  useFocusTrap(open, box, onClose);
  if (!open || !mounted) return null;
  return createPortal(
    <div className={cn(MODAL_BACKDROP_CLASS, backdropClassName)} data-storefront={storefront ? "" : undefined} data-app={appScope ? "" : undefined} dir={dir ?? i18n.dir} lang={lang ?? i18n.lang} onMouseDown={(e) => {
      // Only a press on the backdrop itself closes (the panel stops propagation, so a selection drag that starts inside never does). preventDefault stops the browser's default mousedown focus change to <body>, which would otherwise undo the trap's focus restore.
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      onClose();
    }}>
      <div
        ref={box}
        role="dialog"
        aria-modal
        aria-label={title}
        className={cn(MODAL_PANEL_CLASS, wide ? "max-w-3xl" : "max-w-lg", panelClassName)}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="display min-w-0 text-lg">{title}</h2>
          <button onClick={onClose} className="flex h-10 w-10 items-center justify-center coarse:h-11 coarse:w-11 rounded-lg text-text-secondary hover:bg-text-primary/10 hover:text-text-primary" aria-label={closeLabel ?? i18n.t("ui.close")}>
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
  const appScope = useAppScope();
  const { t: tr, lang: uiLang, dir } = useT();
  const box = useRef<HTMLElement>(null);
  const titleId = useId();
  useEffect(() => setMounted(true), []);
  useFocusTrap(open, box, onClose);
  if (!mounted) return null;
  return createPortal(
    <div className={cn("fixed inset-0 z-50 overflow-hidden", open ? "pointer-events-auto" : "pointer-events-none")} data-app={appScope ? "" : undefined} dir={dir} lang={uiLang}>
      <div className={cn("absolute inset-0 bg-bg-canvas/60 transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none", open ? "opacity-100" : "opacity-0")} onClick={onClose} />
      <aside
        ref={box}
        role="dialog"
        aria-modal={open}
        aria-labelledby={titleId}
        aria-hidden={!open}
        className={cn(
          "absolute end-0 top-0 flex h-full w-full max-w-xl flex-col glass-elevated lg-sheet rounded-none border-y-0 border-e-0 transition-[transform,visibility] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          open ? "visible translate-x-0" : "invisible translate-x-full rtl:-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3">
          <div id={titleId} className="display text-lg">{title}</div>
          <button onClick={onClose} className="flex h-10 w-10 items-center justify-center coarse:h-11 coarse:w-11 rounded-lg text-text-secondary hover:bg-text-primary/10 hover:text-text-primary" aria-label={tr("ui.close")}>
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
    <FadeScroller
      role="tablist"
      wrapperClassName="max-w-full min-w-0 overflow-hidden rounded-xl border border-border-subtle bg-bg-surface [&>span]:from-bg-surface"
      className="snap-tabs p-1"
    >
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)} className="tab-pill">
          {t.label}
        </button>
      ))}
    </FadeScroller>
  );
}

export type CopyMessages = { ok: string; fail: string };

export function CopyButton({ value, label, ariaLabel, title, className, messages }: { value: string; label?: string; ariaLabel?: string; title?: string; className?: string; messages?: CopyMessages }) {
  const [done, setDone] = useState(false);
  const toast = useToast();
  const { t } = useT();
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast("success", messages?.ok ?? (label && label.length < 24 ? t("ui.copiedLabel", { what: label.toLowerCase() }) : value.length > 40 ? t("ui.copiedClipboard") : t("ui.copiedLabel", { what: value })));
        } catch {
          toast("error", messages?.fail ?? t("ui.copyFail"));
        }
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className={cn("inline-flex max-w-full items-center gap-1.5 num min-h-8 coarse:min-h-11 rounded-lg border border-border-strong bg-transparent px-2.5 py-1 text-xs text-text-primary transition-colors duration-150 hover:bg-bg-elevated", className)}
      title={title ?? t("ui.copyTitle")}
      aria-label={ariaLabel ?? t("ui.copyAria", { what: label ?? value })}
    >
      <span className="truncate" dir={label ? undefined : "ltr"}>{label ?? value}</span>
      <span className="relative h-3.5 w-3.5 shrink-0">
        <Copy className={cn("absolute inset-0 h-3.5 w-3.5 opacity-60 transition-opacity duration-150", done && "opacity-0")} />
        <Check className={cn("absolute inset-0 h-3.5 w-3.5 text-accent-fg transition-opacity duration-150", done ? "opacity-100" : "opacity-0")} />
      </span>
    </button>
  );
}

export function ProgressBar({ value, max, tone = "brand" }: { value: number; max: number; tone?: "brand" | "accent" | "warn" }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const color = pct > 90 ? "bg-status-offline" : tone === "warn" ? "bg-status-pending" : "bg-accent-primary";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-inset">
      <div className={cn("h-full rounded-full", color)} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function EmptyState({ icon, title, children, action, testId }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border-strong px-6 py-10 text-center">
      {icon && <div className="mb-3 text-text-muted">{icon}</div>}
      <div className="font-semibold text-text-primary">{title}</div>
      {children && <div className="mt-1 max-w-md text-sm text-text-secondary">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-text-muted">{hint}</span>}
    </label>
  );
}
