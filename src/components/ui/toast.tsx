"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";
import type { ToastLink } from "@/lib/action";

type Kind = "success" | "error" | "info";
type Toast = { id: number; kind: Kind; text: string; link?: ToastLink };
type Push = (kind: Kind, text: string, link?: ToastLink) => void;

const ToastCtx = createContext<Push>(() => {});

const STYLE: Record<Kind, string> = {
  success: "border-line bg-surface2 text-zinc-100 [&>svg]:text-brand",
  error: "border-red-500/30 bg-surface2 text-red-100 [&>svg]:text-red-400",
  info: "border-line bg-surface2 text-zinc-100 [&>svg]:text-ice",
};
const ICON = { success: CheckCircle2, error: AlertTriangle, info: Info };

/** Stacked toasts (max 4) with optional action link; errors stay longer. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const recent = useRef(new Map<string, number>());
  const push = useCallback<Push>((kind, text, link) => {
    // An identical notification fired twice in a row (double tap, duplicate refresh) is shown once.
    const key = `${kind}|${text}|${link?.href ?? ""}`;
    const now = Date.now();
    if (now - (recent.current.get(key) ?? 0) < 1500) return;
    recent.current.set(key, now);
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, kind, text, link }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 7000 : link ? 6500 : 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-3 end-3 sm:bottom-4 sm:end-4 z-[100] flex w-[min(20rem,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => {
          const Icon = ICON[t.kind];
          return (
            <div key={t.id} role={t.kind === "error" ? "alert" : "status"} className={`toast-in pointer-events-auto flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm shadow-xl backdrop-blur ${STYLE[t.kind]}`}>
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">
                {t.text}
                {t.link && (
                  <Link href={t.link.href} className="ms-1 font-semibold underline underline-offset-2 hover:opacity-80" data-testid="toast-link">
                    {t.link.label}
                  </Link>
                )}
              </span>
              <button onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} aria-label="Dismiss notification">
                <X className="h-3.5 w-3.5 opacity-60" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}
