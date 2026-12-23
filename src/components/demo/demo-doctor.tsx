"use client";

import { useState } from "react";
import { Bug, Check, RefreshCw, Stethoscope, Undo2, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";
import { DOCTOR_IDS, DOCTOR_SAMPLES, applyDoctorFix, diagnoseSample, doctorLog, initialDoctor, undoDoctorFix, type DoctorId } from "@/lib/demo-doctor";
import { diagnoseDemoCrash, type DemoState } from "@/lib/demo-sim";
import { translate, type Lang } from "@/lib/i18n-dict";
import { dxDetail, dxTitle } from "@/lib/dx-text";
import { DiagnosisSteps, DxText } from "@/components/panel/diagnosis-view";

export type LiveCrash = { state: DemoState; crashed: boolean; onSimulate: () => void; onFix: () => void };

/**
 * The one Crash & log doctor card. Top: crash the live demo server and fix it in one click. Below: five sample logs
 * with a plain-language diagnosis and a simulated apply/undo fix.
 */
export function DoctorSection({ lang, live }: { lang: Lang; live: LiveCrash }) {
  const tr = (k: string) => translate(lang, k);
  const [sel, setSel] = useState<DoctorId>("oom");
  const [applied, setApplied] = useState(initialDoctor);
  const finding = diagnoseSample(sel);
  const liveFinding = live.crashed ? diagnoseDemoCrash() : null;
  const done = applied[sel];
  const lines = doctorLog(sel, done);
  const crashLines = DOCTOR_SAMPLES[sel].log.length;

  return (
    <section className="card min-w-0 space-y-3 p-4" aria-labelledby="demo-doctor-title" data-testid="demo-doctor">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="demo-doctor-title" className="flex items-center gap-2 font-semibold text-white"><Stethoscope className="h-4 w-4 text-ice" aria-hidden /> {tr("demo.doc.title")}</h2>
        <button type="button" className="btn-ghost btn-sm min-h-11 lg:min-h-9" disabled={live.state !== "ONLINE"} onClick={live.onSimulate} data-testid="demo-simulate-crash"><Bug className="h-4 w-4" aria-hidden /> {tr("demo.doc.simulate")}</button>
      </div>
      {liveFinding ? (
        <div className="card-2 p-3.5" data-testid="demo-diagnosis">
          <div className="eyebrow !text-ember">{tr("demo.doc.liveTitle")}</div>
          <div className="mt-1 font-semibold text-white"><DxText parts={dxTitle(lang, liveFinding)} /></div>
          <p className="mt-1 text-sm leading-snug text-zinc-400"><DxText parts={dxDetail(lang, liveFinding)} /></p>
          <button type="button" className="btn-primary btn-sm mt-3 min-h-11 lg:min-h-9" onClick={live.onFix} data-testid="demo-fix"><RefreshCw className="h-4 w-4" aria-hidden /> {tr("demo.doc.liveFix")}</button>
        </div>
      ) : (
        <p className="text-sm text-zinc-400">{live.state === "ONLINE" ? tr("demo.doc.liveHint") : tr("demo.doc.needStart")}</p>
      )}
      <div className="border-t border-white/[0.08] pt-3">
        <h3 className="font-semibold text-white">{tr("demo.doc.samplesTitle")}</h3>
        <p className="mt-1 text-sm text-zinc-400">{tr("demo.doc.hint")}</p>
      </div>
      <div role="tablist" aria-label={tr("demo.doc.samples")} className="snap-tabs">
        {DOCTOR_IDS.map((id) => (
          <button key={id} type="button" role="tab" id={`demo-doctor-tab-${id}`} aria-selected={sel === id} aria-controls="demo-doctor-panel" onClick={() => setSel(id)} className="tab-pill min-h-11 whitespace-nowrap sm:min-h-10" data-testid={`demo-doctor-tab-${id}`}>
            {tr(`demo.doc.tab.${id}`)}
          </button>
        ))}
      </div>
      <div id="demo-doctor-panel" role="tabpanel" aria-labelledby={`demo-doctor-tab-${sel}`} className="space-y-3">
        <div className="num max-h-56 overflow-auto rounded-lg border border-white/[0.08] bg-black/30 p-3 text-xs leading-relaxed text-zinc-300" dir="ltr" role="log" aria-label={tr("demo.doc.logLabel")} tabIndex={0} data-testid="demo-doctor-log">
          {lines.map((l, i) => (
            <div key={`${sel}-${i}`} className={cn("break-words", i < crashLines ? (/ERROR/.test(l) ? "text-red-300" : /WARN/.test(l) ? "text-amber-300" : "") : "text-emerald-300")}>{l}</div>
          ))}
        </div>
        {finding && (
          <div className="border-t border-white/[0.08] pt-3" data-testid="demo-doctor-result">
            <div className="eyebrow !text-ember">{tr("demo.doc.diagnosis")}</div>
            <div className="mt-1 font-semibold text-white"><DxText parts={dxTitle(lang, finding)} /></div>
            <p className="mt-1 text-sm leading-snug text-zinc-400"><DxText parts={dxDetail(lang, finding)} /></p>
            <DiagnosisSteps key={sel} d={finding} lang={lang} />
            {done ? (
              <div className="mt-3 flex flex-wrap items-center gap-3" data-testid="demo-doctor-applied">
                <p className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold text-emerald-300" role="status"><Check className="h-4 w-4 shrink-0" aria-hidden /> {tr("demo.doc.applied")}</p>
                <button type="button" className="btn-ghost btn-sm min-h-11 lg:min-h-9" onClick={() => setApplied((s) => undoDoctorFix(s, sel))} data-testid="demo-doctor-undo"><Undo2 className="h-4 w-4" aria-hidden /> {tr("demo.doc.undo")}</button>
              </div>
            ) : (
              <button type="button" className="btn-primary btn-sm mt-3 min-h-11 lg:min-h-9" onClick={() => setApplied((s) => applyDoctorFix(s, sel))} data-testid="demo-doctor-fix"><Wrench className="h-4 w-4" aria-hidden /> {tr(`demo.doc.fix.${sel}`)}</button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
