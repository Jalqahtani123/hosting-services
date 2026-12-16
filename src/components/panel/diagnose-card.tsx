"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, Stethoscope, X, XCircle } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { acceptEula, setJavaVersion } from "@/actions/tools";
import { diagnoseLog, type DiagnosisFix, type DiagnosisSeverity } from "@/lib/log-diagnosis";
import { cn } from "@/lib/utils";
import type { ToolId } from "./tools";

const SEVERITY: Record<DiagnosisSeverity, { box: string; icon: React.ReactNode; label: string }> = {
  bad: { box: "border-red-500/30 bg-red-500/10", icon: <XCircle className="h-4 w-4 text-red-400" />, label: "Problem" },
  warn: { box: "border-amber-400/30 bg-amber-400/10", icon: <AlertTriangle className="h-4 w-4 text-amber-300" />, label: "Warning" },
  info: { box: "border-sky-400/30 bg-sky-400/10", icon: <Info className="h-4 w-4 text-sky-300" />, label: "Heads up" },
};

/** Console "Diagnose log" card: what is wrong in the recent output, in plain English, with a button that fixes or opens the right tool. */
export function DiagnoseCard({
  serverId, lines, locks, onTool, onClose,
}: {
  serverId: string;
  lines: string[];
  locks?: Partial<Record<ToolId, string | null>>;
  onTool: (tool: ToolId) => void;
  onClose: () => void;
}) {
  const { run, pending } = useAction();
  const [accepted, setAccepted] = useState(false);
  const [javaSet, setJavaSet] = useState(false);
  const findings = useMemo(() => diagnoseLog(lines), [lines]);

  async function apply(fix: DiagnosisFix) {
    if (fix.action === "acceptEula") {
      const r = await run(() => acceptEula(serverId), { refresh: false });
      if (r.ok) setAccepted(true);
      return;
    }
    if (fix.action === "setJava" && fix.value) {
      const r = await run(() => setJavaVersion(serverId, Number(fix.value)), { refresh: false });
      if (r.ok) setJavaSet(true);
      return;
    }
    onTool(fix.tool);
  }

  return (
    <section className="border-b border-white/5 bg-black/20 px-3 py-3 sm:px-4" aria-label="Log diagnosis" data-testid="diagnose-card">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Stethoscope className="h-4 w-4 text-indigo-300" /> Log diagnosis
          <span className="text-xs font-normal text-slate-500">{findings.length ? `${findings.length} found` : "all clear"}</span>
        </h3>
        <button className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white sm:h-8 sm:w-8" onClick={onClose} aria-label="Close diagnosis"><X className="h-4 w-4" /></button>
      </div>
      <div className="max-h-[min(22rem,50vh)] space-y-2 overflow-y-auto pr-0.5 scrollbar-thin">
        {findings.length === 0 && (
          <p className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2.5 text-sm text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0" /> No known problems found in the recent console output.
          </p>
        )}
        {findings.map((d) => {
          const s = SEVERITY[d.severity];
          const locked = d.fix ? (locks?.[d.fix.tool] ?? null) : null;
          const done = (d.fix?.action === "acceptEula" && accepted) || (d.fix?.action === "setJava" && !!d.fix.value && javaSet);
          return (
            <article key={d.id} className={cn("flex min-w-0 flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-start sm:justify-between", s.box)} data-testid={`diagnosis-${d.id}`}>
              <div className="min-w-0">
                <h4 className="flex items-start gap-2 text-sm font-semibold text-white">
                  <span className="mt-0.5 shrink-0" title={s.label}>{s.icon}</span>
                  <span className="min-w-0 break-words">{d.title}</span>
                </h4>
                <p className="mt-1 break-words text-xs text-slate-300">{d.detail}</p>
              </div>
              {d.fix && (
                <button
                  className="btn-ghost btn-sm min-h-11 w-full shrink-0 justify-center border border-white/10 sm:min-h-8 sm:w-auto"
                  disabled={pending || !!locked || done}
                  title={locked ?? undefined}
                  onClick={() => void apply(d.fix!)}
                >
                  {pending && (d.fix.action === "acceptEula" || d.fix.action === "setJava") ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : done ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> : null}
                  {done ? (d.fix.action === "setJava" ? "Java switched, restart the server" : "Accepted, start the server") : d.fix.label}
                </button>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
