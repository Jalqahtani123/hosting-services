"use client";

import { useState } from "react";
import { CopyButton } from "@/components/ui/primitives";
import { dxStep, dxUi, type DxPart } from "@/lib/dx-text";
import type { Lang } from "@/lib/i18n-dict";
import type { Diagnosis } from "@/lib/log-diagnosis";
import { cn } from "@/lib/utils";

/** Finding text from dxParts: interpolated values (plugin names, ports, versions, files) are isolated with <bdi dir="ltr"> so they read correctly inside Arabic. */
export function DxText({ parts }: { parts: DxPart[] }) {
  if (parts.length === 1 && !parts[0].value) return <>{parts[0].text}</>;
  return (
    <>
      {parts.map((p, i) => (p.value ? <bdi key={i} dir="ltr">{p.text}</bdi> : <span key={i}>{p.text}</span>))}
    </>
  );
}

/**
 * "Next steps" checklist under a finding. Ticking a step only tracks progress on this screen (local state, nothing is saved
 * or sent); a step with `copy` gets a Copy button for the note to paste into a support ticket. Safe in the demo too: no actions.
 */
export function DiagnosisSteps({ d, lang = "en" }: { d: Diagnosis; lang?: Lang }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const steps = d.steps ?? [];
  if (!steps.length) return null;
  const headId = `diagnosis-steps-${d.id}`;
  const toggle = (id: string) => setTicked((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));
  return (
    <div className="mt-3 border-t border-border-subtle pt-2" data-testid={headId}>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <p id={headId} className="text-xs font-semibold text-text-primary">{dxUi(lang, "steps")}</p>
        <span className="text-xs text-text-secondary" role="status">{dxUi(lang, "progress", { done: ticked.length, total: steps.length })}</span>
      </div>
      <ol role="list" className="mt-1 list-none space-y-0.5 [counter-reset:step]" aria-labelledby={headId}>
        {steps.map((s) => {
          const text = dxStep(lang, d, s);
          const on = ticked.includes(s.id);
          return (
            <li key={s.id} className="relative ps-6 text-xs text-text-secondary [counter-increment:step] before:absolute before:left-0 rtl:before:left-auto rtl:before:right-0 before:top-1 coarse:before:top-3.5 before:text-text-secondary before:content-[counter(step)'.'] before:[direction:ltr] before:[unicode-bidi:isolate]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1 coarse:min-h-11">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-accent-primary" checked={on} onChange={() => toggle(s.id)} data-testid={`diagnosis-step-${d.id}-${s.id}`} />
                  <span className={cn("min-w-0 break-words", on && "text-text-secondary line-through")}>{text}</span>
                </label>
                {s.copy && (
                  <CopyButton
                    value={s.copy}
                    label={dxUi(lang, "copy")}
                    ariaLabel={dxUi(lang, "copyAria", { label: text })}
                    title={dxUi(lang, "copyTitle")}
                    messages={{ ok: dxUi(lang, "copied"), fail: dxUi(lang, "copyFail") }}
                    className="min-w-11 justify-center coarse:min-h-11"
                  />
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
