import type { ReactNode } from "react";

/** Title + plain-English explanation at the top of every server tool. */
export function ToolHeader({ icon, title, children, actions }: { icon: ReactNode; title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated text-accent-primary sm:h-10 sm:w-10 sm:rounded-xl">{icon}</span>
        <div className="min-w-0">
          <h2 className="display text-lg">{title}</h2>
          <p className="mt-0.5 max-w-2xl text-sm leading-snug text-text-secondary">{children}</p>
        </div>
      </div>
      {actions}
    </div>
  );
}

export function PanelCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`card p-4 sm:p-5 ${className}`}>{children}</div>;
}
