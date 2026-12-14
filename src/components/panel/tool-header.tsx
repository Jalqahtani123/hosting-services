import type { ReactNode } from "react";

/** Title + plain-English explanation at the top of every server tool. */
export function ToolHeader({ icon, title, children, actions }: { icon: ReactNode; title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">{icon}</span>
        <div>
          <h2 className="text-lg font-bold text-white">{title}</h2>
          <p className="max-w-2xl text-sm text-slate-400">{children}</p>
        </div>
      </div>
      {actions}
    </div>
  );
}

export function PanelCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-indigo-400/10 bg-[#121530]/80 p-5 ${className}`}>{children}</div>;
}
