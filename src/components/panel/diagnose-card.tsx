"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, Stethoscope, X, XCircle } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { acceptEula, setJavaVersion } from "@/actions/tools";
import { diagnoseLog, type DiagnosisFix, type DiagnosisSeverity } from "@/lib/log-diagnosis";
import { dxDetail, dxFixLabel, dxSeverity, dxText, dxTitle, dxUi } from "@/lib/dx-text";
import type { Lang } from "@/lib/i18n-dict";
import { cn } from "@/lib/utils";
import type { ToolId } from "./tools";
import { DiagnosisSteps, DxText } from "./diagnosis-view";

const SEVERITY: Record<DiagnosisSeverity, { box: string; icon: React.ReactNode }> = {
  bad: { box: "border-status-offline/30 bg-status-offline/10", icon: <XCircle className="h-4 w-4 text-status-offline" /> },
  warn: { box: "border-status-pending/30 bg-status-pending/10", icon: <AlertTriangle className="h-4 w-4 text-status-pending" /> },
  info: { box: "border-border-strong bg-bg-elevated", icon: <Info className="h-4 w-4 text-text-secondary" /> },
};

/** Console "Diagnose log" card: what is wrong in the recent output, in plain English, with a button that fixes or opens the right tool. */
export function DiagnoseCard({
  serverId, lines, locks, onTool, onClose, lang = "en",
}: {
  /** the panel is English; the demo-style callers can pass their language */
  lang?: Lang;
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
    // locked tools (no permission, external server, suspended) never run or open anything, whatever the button state
    if (locks?.[fix.tool]) return;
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
    <section className="banner-in border-b border-border-subtle bg-bg-inset px-3 py-3 sm:px-4" aria-label={dxUi(lang, "title")} data-testid="diagnose-card">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
          <Stethoscope className="h-4 w-4 text-accent-fg" /> {dxUi(lang, "title")}
          <span className="text-xs font-normal text-text-secondary">{findings.length ? dxUi(lang, "found", { n: findings.length }) : dxUi(lang, "clear")}</span>
        </h3>
        <button className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-elevated hover:text-text-primary sm:h-8 sm:w-8" onClick={onClose} aria-label={dxUi(lang, "close")}><X className="h-4 w-4" /></button>
      </div>
      <div className="max-h-[min(22rem,50vh)] space-y-2 overflow-y-auto pe-0.5 scrollbar-thin">
        {findings.length === 0 && (
          <p className="flex items-center gap-2 rounded-xl border border-accent-primary/30 bg-accent-muted px-3 py-2.5 text-sm text-accent-fg">
            <CheckCircle2 className="h-4 w-4 shrink-0" /> {dxUi(lang, "none")}
          </p>
        )}
        {findings.map((d) => {
          const s = SEVERITY[d.severity];
          const locked = d.fix ? (locks?.[d.fix.tool] ?? null) : null;
          const done = (d.fix?.action === "acceptEula" && accepted) || (d.fix?.action === "setJava" && !!d.fix.value && javaSet);
          return (
            <article key={d.id} className={cn("flex min-w-0 flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-start sm:justify-between", s.box)} data-testid={`diagnosis-${d.id}`}>
              <div className="min-w-0 sm:flex-1">
                <h4 className="flex items-start gap-2 text-sm font-semibold text-text-primary">
                  <span className="mt-0.5 shrink-0" title={dxSeverity(lang, d.severity)}>{s.icon}</span>
                  <span className="min-w-0 break-words"><DxText parts={dxTitle(lang, d)} /></span>
                </h4>
                <p className="mt-1 break-words text-xs text-text-secondary"><DxText parts={dxDetail(lang, d)} /></p>
                <DiagnosisSteps d={d} lang={lang} />
              </div>
              {d.fix && (
                <div className="flex shrink-0 flex-col items-stretch gap-1 sm:items-end">
                <button
                  className="btn-ghost btn-sm min-h-11 w-full shrink-0 justify-center border border-border-subtle sm:min-h-8 sm:w-auto"
                  disabled={pending || !!locked || done}
                  aria-describedby={locked ? `diagnosis-lock-${d.id}` : undefined}
                  onClick={() => void apply(d.fix!)}
                >
                  {pending && (d.fix.action === "acceptEula" || d.fix.action === "setJava") ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : done ? <CheckCircle2 className="h-3.5 w-3.5 text-accent-fg" /> : null}
                  {done ? dxText(lang, d.fix.action === "setJava" ? "dx.fix.javaDone" : "dx.fix.eulaDone", d.fix.action === "setJava" ? "Java switched, restart the server" : "Accepted, start the server") : dxFixLabel(lang, d.fix)}
                </button>
                {locked && <p id={`diagnosis-lock-${d.id}`} className="max-w-56 text-[11px] text-status-pending sm:text-end" data-testid={`diagnosis-lock-${d.id}`}>{dxUi(lang, "noPerm")}</p>}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
