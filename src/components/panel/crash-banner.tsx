"use client";

import { AlertOctagon, Gauge, MemoryStick, X } from "lucide-react";
import { useState } from "react";
import { diagnose, type CrashKindName } from "@/lib/crash-diagnosis";
import { TimeAgo } from "@/components/time-ago";

export type CrashInfo = { kind: CrashKindName; restarted: boolean; createdAt: string; detail: string | null };

/** Plain-English "what happened & how to fix it" banner shown above the console after a crash. */
export function CrashBanner({ crash, onTool }: { crash: CrashInfo; onTool: (tool: "profiler" | "billing") => void }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  const loop = !crash.restarted;
  const d = diagnose(crash.kind, crash.restarted, loop);
  return (
    <div role="alert" data-testid="crash-banner" className="banner-in rounded-2xl border border-status-pending/40 bg-status-pending/10 p-4">
      <div className="flex items-start gap-3">
        <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-status-pending" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-text-primary">
            {d.title} <span className="text-xs font-normal text-status-pending">· <TimeAgo date={crash.createdAt} /></span>
          </div>
          <p className="mt-1 text-sm text-status-pending">{d.body}</p>
          {crash.detail && <pre className="mt-2 overflow-x-auto rounded-lg bg-bg-inset p-2 font-mono text-[11px] text-status-offline">{crash.detail}</pre>}
          <ul className="mt-2 list-disc space-y-0.5 ps-5 text-sm text-status-pending">
            {d.tips.map((t) => <li key={t}>{t}</li>)}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-ghost btn-sm" onClick={() => onTool("profiler")}><Gauge className="h-3.5 w-3.5" /> Open Lag Profiler</button>
            {crash.kind === "OOM" && <button className="btn-ghost btn-sm" onClick={() => onTool("billing")}><MemoryStick className="h-3.5 w-3.5" /> Upgrade RAM</button>}
          </div>
        </div>
        <button className="rounded p-1 text-status-pending hover:text-text-primary" onClick={() => setHidden(true)} aria-label="Dismiss crash notice"><X className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
