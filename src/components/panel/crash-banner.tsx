"use client";

import { AlertOctagon, Gauge, MemoryStick, Stethoscope, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { CrashKindName } from "@/lib/crash-diagnosis";
import { resolveCrash, tagTitle } from "@/lib/crash-detail";
import { dxDetail, dxFixLabel, dxStep, dxTitle, dxUi } from "@/lib/dx-text";
import { TimeAgo } from "@/components/time-ago";
import { useT } from "@/components/i18n-provider";
import { DxText } from "./diagnosis-view";
import type { ToolId } from "./tools";

export type CrashInfo = { kind: CrashKindName; restarted: boolean; createdAt: string; detail: string | null };

/** Fixes the banner may open (it only ever opens a tool; applying a fix is the Diagnose card's job). */
const TIP_COUNT = { loop: 3, oom: 4, crash: 3 } as const;
const OPENERS = new Set([undefined, "openBilling", "openFiles", "openPlugins", "openProperties"]);

/** Plain-language "what happened & how to fix it" banner shown above the console after a crash, built from the same diagnoser as the Diagnose card. */
export function CrashBanner({ crash, onTool, onDiagnose, locks }: { crash: CrashInfo; onTool: (tool: ToolId) => void; onDiagnose: () => void; locks?: Partial<Record<ToolId, string | null>> }) {
  const { t, lang } = useT();
  const [hidden, setHidden] = useState(false);
  const view = useMemo(() => resolveCrash(crash.detail), [crash.detail]);
  if (hidden) return null;
  const loop = !crash.restarted;
  const g = loop ? "loop" : crash.kind === "OOM" ? "oom" : "crash";
  const f = view.finding;
  const cause = f ? null : tagTitle(lang, view.tag);
  const tips = f
    ? (f.steps ?? []).filter((s) => s.id !== "report").slice(0, 3).map((s) => ({ key: s.id, text: dxStep(lang, f, s) }))
    : Array.from({ length: TIP_COUNT[g] }, (_, i) => ({ key: `${g}${i}`, text: t(`panel.crash.tip.${g}.${i + 1}`) }));
  const fix = f?.fix && OPENERS.has(f.fix.action) ? f.fix : null;
  const lockOf = (tool: ToolId) => locks?.[tool] ?? null;
  const locked = [fix?.tool, "profiler", crash.kind === "OOM" ? "billing" : undefined].some((x) => x && lockOf(x as ToolId));
  const btn = "btn-ghost btn-sm min-h-11 sm:min-h-8";
  return (
    <div role="alert" data-testid="crash-banner" className="banner-in rounded-2xl border border-status-pending/40 bg-status-pending/10 p-4">
      <div className="flex items-start gap-3">
        <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-status-pending" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-text-primary">
            {t(`panel.crash.t.${loop ? "loop" : crash.kind === "OOM" ? "oomR" : "crashR"}`)} <span className="text-xs font-normal text-status-pending">· <TimeAgo date={crash.createdAt} /></span>
          </div>
          {f ? (
            <div className="mt-1 text-sm text-status-pending" data-testid="crash-cause">
              <p className="font-medium">{t("panel.crash.cause")}: <DxText parts={dxTitle(lang, f)} /></p>
              <p className="mt-0.5 break-words"><DxText parts={dxDetail(lang, f)} /></p>
            </div>
          ) : (
            <>
              {cause && <p className="mt-1 text-sm font-medium text-status-pending" data-testid="crash-cause">{t("panel.crash.cause")}: {cause}</p>}
              <p className="mt-1 text-sm text-status-pending">{t(`panel.crash.b.${g}`)}</p>
            </>
          )}
          {view.line && <pre dir="ltr" className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-bg-inset p-2 font-mono text-[11px] text-status-offline">{view.line}</pre>}
          <ul className="mt-2 list-disc space-y-0.5 ps-5 text-sm text-status-pending">
            {tips.map((x) => <li key={x.key}>{x.text}</li>)}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={btn} onClick={onDiagnose} data-testid="crash-diagnose" title={t("panel.crash.diagnoseHint")}><Stethoscope className="h-3.5 w-3.5" /> {t("panel.crash.diagnose")}</button>
            {f && fix && (
              <button className={btn} onClick={() => onTool(fix.tool)} disabled={!!lockOf(fix.tool)} aria-describedby={lockOf(fix.tool) ? "crash-lock" : undefined}>{dxFixLabel(lang, fix)}</button>
            )}
            <button className={btn} onClick={() => onTool("profiler")} disabled={!!lockOf("profiler")} aria-describedby={lockOf("profiler") ? "crash-lock" : undefined}><Gauge className="h-3.5 w-3.5" /> {t("panel.crash.profiler")}</button>
            {crash.kind === "OOM" && fix?.tool !== "billing" && (
              <button className={btn} onClick={() => onTool("billing")} disabled={!!lockOf("billing")} aria-describedby={lockOf("billing") ? "crash-lock" : undefined}><MemoryStick className="h-3.5 w-3.5" /> {t("panel.crash.ram")}</button>
            )}
          </div>
          {locked && <p id="crash-lock" className="mt-1 text-xs text-status-pending" data-testid="crash-lock">{dxUi(lang, "noPerm")}</p>}
        </div>
        <button className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-status-pending hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-fg" onClick={() => setHidden(true)} aria-label={t("panel.crash.dismiss")}><X className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
