"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";
import type { ToastLink } from "@/lib/action";
import { translate } from "@/lib/i18n-dict";

type Kind = "success" | "error" | "info";
type Toast = { id: number; kind: Kind; text: string; link?: ToastLink };
type Push = (kind: Kind, text: string, link?: ToastLink) => void;

const ToastCtx = createContext<Push>(() => {});

const STYLE: Record<Kind, string> = {
  success: "text-text-primary [&>svg]:text-status-online",
  error: "text-status-offline [&>svg]:text-status-offline",
  info: "text-text-primary [&>svg]:text-status-info",
};
const ICON = { success: CheckCircle2, error: AlertTriangle, info: Info };

/** Stacked toasts (max 4) with optional action link; errors stay longer. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  // The provider sits in the root layout (always LTR); storefront pages set their own direction, so follow the [data-storefront] wrapper when a toast fires.
  const [dir, setDir] = useState<"ltr" | "rtl">("ltr");
  const [dismissLabel, setDismissLabel] = useState("Dismiss notification");
  const recent = useRef(new Map<string, number>());
  const push = useCallback<Push>((kind, text, link) => {
    // An identical notification fired twice in a row (double tap, duplicate refresh) is shown once.
    const key = `${kind}|${text}|${link?.href ?? ""}`;
    const now = Date.now();
    if (now - (recent.current.get(key) ?? 0) < 1500) return;
    recent.current.set(key, now);
    const rtl = document.querySelector("[data-storefront]")?.getAttribute("dir") === "rtl";
    setDir(rtl ? "rtl" : "ltr");
    setDismissLabel(translate(rtl ? "ar" : "en", "toast.dismiss"));
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, kind, text, link }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 7000 : link ? 6500 : 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-3 end-3 sm:bottom-4 sm:end-4 z-[100] flex w-[min(20rem,calc(100vw-2rem))] flex-col gap-2" aria-live="polite" dir={dir}>
        {toasts.map((t) => {
          const Icon = ICON[t.kind];
          return (
            <div
              key={t.id}
              role={t.kind === "error" ? "alert" : "status"}
              data-kind={t.kind}
              style={{ "--toast-ms": `${t.kind === "error" ? 7000 : t.link ? 6500 : 4500}ms` } as CSSProperties}
              className={`toast-in glass-toast lg-sheet pointer-events-auto relative flex items-start gap-2 overflow-hidden rounded-xl border px-3 py-2.5 text-sm ${STYLE[t.kind]}`}
              onTouchStart={(e) => {
                e.currentTarget.dataset.x0 = String(e.touches[0].clientX);
                e.currentTarget.style.transition = "none"; // the spring would make the drag lag behind the finger
              }}
              onTouchMove={(e) => {
                const dx = e.touches[0].clientX - Number(e.currentTarget.dataset.x0 ?? 0);
                e.currentTarget.style.transform = `translateX(${dx}px)`;
                e.currentTarget.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 200));
              }}
              onTouchEnd={(e) => {
                e.currentTarget.style.transition = "";
                const dx = parseFloat(e.currentTarget.style.transform.replace(/[^-\d.]/g, "")) || 0;
                if (Math.abs(dx) > 80) setToasts((x) => x.filter((y) => y.id !== t.id));
                else {
                  e.currentTarget.style.transform = "";
                  e.currentTarget.style.opacity = "";
                }
              }}
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">
                {t.text}
                {t.link && (
                  <Link href={t.link.href} className="ms-1 font-semibold underline underline-offset-2 hover:opacity-80" data-testid="toast-link">
                    {t.link.label}
                  </Link>
                )}
              </span>
              <button onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} aria-label={dismissLabel}>
                <X className="h-3.5 w-3.5 opacity-60" />
              </button>
              <i className="glass-toast-bar" aria-hidden="true" />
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
