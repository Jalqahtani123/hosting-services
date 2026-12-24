import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Page header shared by every admin screen: display title, quiet helper line, actions on the right (wrap on mobile). */
export function PageHeader({ title, children, actions, testId }: { title: ReactNode; children?: ReactNode; actions?: ReactNode; testId?: string }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3" data-testid={testId}>
      <div className="min-w-0">
        <h1 className="display text-2xl">{title}</h1>
        {children && <p className="mt-1 max-w-3xl text-sm text-text-secondary">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** A hairline section card with an eyebrow-style title row. */
export function SectionCard({ title, icon, action, children, className, testId }: { title?: ReactNode; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; testId?: string }) {
  return (
    <section className={cn("rounded-xl border border-border-subtle", className)} data-testid={testId}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3 sm:px-5">
          <h2 className="flex min-w-0 items-center gap-2 text-sm font-medium tracking-tight text-text-primary">
            {icon && <span className="text-text-secondary">{icon}</span>}
            <span className="truncate">{title}</span>
          </h2>
          {action}
        </div>
      )}
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

/** One figure with an eyebrow label, mono digits and an optional sub line. Tone only colours the value (ice = telemetry, ember = warning). */
export function StatTile({ label, value, sub, tone = "neutral", className }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: "neutral" | "ice" | "warn" | "alert"; className?: string }) {
  return (
    <div className={cn("min-w-0 p-3 sm:p-4", className)}>
      <div className="eyebrow truncate">{label}</div>
      <div className={cn("num mt-1 break-words text-xl font-semibold sm:text-2xl", tone === "ice" ? "text-accent-primary" : tone === "warn" ? "text-status-pending" : tone === "alert" ? "text-status-offline" : "text-text-primary")}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-text-secondary">{sub}</div>}
    </div>
  );
}

/** Quiet empty state for tables and lists. */
export function EmptyPanel({ title, children, testId }: { title: string; children?: ReactNode; testId?: string }) {
  return (
    <div className="px-4 py-8 text-center" data-testid={testId}>
      <div className="text-sm font-medium text-text-secondary">{title}</div>
      {children && <p className="mx-auto mt-1 max-w-md text-xs text-text-secondary">{children}</p>}
    </div>
  );
}
