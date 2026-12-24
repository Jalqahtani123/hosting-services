"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { READONLY_TABS, type Cell, type FormField, type RoSection } from "@/lib/demo-readonly";
import type { DemoTabId } from "@/lib/demo-sim";
import { useDemo } from "./demo-context";
import { Switch } from "./demo-plugins-tab";

function useCell() {
  const { tr } = useDemo();
  return (c: Cell) => (typeof c === "string" ? <bdi dir="ltr" className="num">{c}</bdi> : tr(c.k, c.vars));
}

/** A button that looks and reads as switched off: aria-disabled, a title that says why, and a click that only shows the sandbox notice. */
function SandboxButton({ label, className = "btn-ghost btn-sm min-h-11 lg:min-h-9" }: { label: string; className?: string }) {
  const { tr, sandbox } = useDemo();
  return (
    <button type="button" aria-disabled="true" title={tr("demo.sandbox.toast")} onClick={sandbox} className={`${className} cursor-not-allowed opacity-60`}>
      {tr(label)}
    </button>
  );
}

function Section({ s, values, set, tabTitle }: { s: RoSection; tabTitle: string; values: Record<string, string | boolean>; set: (id: string, v: string | boolean) => void }) {
  const { tr, sandbox } = useDemo();
  const cell = useCell();
  // A card titled like the tab itself ("Backups" under the "Backups" heading) is a plain label, not a second heading.
  const Heading = "title" in s && s.title && tr(s.title) === tabTitle ? "div" : "h3";
  const title = "title" in s && s.title ? <Heading className="mb-3 font-semibold text-text-primary">{tr(s.title)}</Heading> : null;

  if (s.kind === "kv") {
    return (
      <section className="card min-w-0 p-4 sm:p-5">
        {title}
        <dl className="divide-y divide-border-subtle">
          {s.rows.map((r) => (
            <div key={r.label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-sm first:pt-0 last:pb-0">
              <dt className="text-text-secondary">{tr(r.label)}</dt>
              <dd className="min-w-0 break-words text-end text-text-primary">{cell(r.value)}</dd>
            </div>
          ))}
        </dl>
      </section>
    );
  }

  if (s.kind === "table") {
    return (
      <section className="card min-w-0 p-4 sm:p-5">
        {title}
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>{s.head.map((h) => <th scope="col" key={h} className="text-start">{tr(h)}</th>)}</tr>
            </thead>
            <tbody>
              {s.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((c, j) => <td key={j} className="text-sm">{cell(c)}</td>)}
                  {s.rowActions && (
                    <td>
                      <div className="flex flex-wrap gap-1.5">
                        {(s.rowActions[i] ?? []).map((a) => <SandboxButton key={a} label={a} />)}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  if (s.kind === "form") {
    return (
      <section className="card min-w-0 p-4 sm:p-5">
        {title}
        {s.memory && <p className="mb-2 text-xs text-text-secondary">{tr("demo.ro.memory")}</p>}
        <div className="divide-y divide-border-subtle">
          {s.fields.map((f: FormField) => (
            <div key={f.id} className="flex min-h-11 items-center justify-between gap-3 py-1.5">
              {f.type === "toggle" ? (
                <>
                  <span className="min-w-0 text-sm text-text-primary">{tr(f.label)}</span>
                  <Switch on={f.locked ? f.value : values[f.id] === true} label={tr(f.label)} locked={f.locked} onToggle={() => (f.locked ? sandbox() : set(f.id, values[f.id] !== true))} testId={`demo-prop-${f.id}`} />
                </>
              ) : (
                <label className="flex w-full min-w-0 items-center justify-between gap-3 text-sm text-text-primary">
                  <span className="min-w-0">{tr(f.label)}</span>
                  <select className="input min-h-11 w-40 max-w-[50%] lg:min-h-9" value={String(values[f.id])} onChange={(e) => set(f.id, e.target.value)} data-testid={`demo-prop-${f.id}`}>
                    {f.options.map((o) => <option key={o.value} value={o.value}>{tr(o.label)}</option>)}
                  </select>
                </label>
              )}
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (s.kind === "code") {
    return (
      <section className="card min-w-0 p-4 sm:p-5">
        {title}
        <pre className="num font-mono overflow-x-auto whitespace-pre-wrap break-all rounded-lg border border-border-subtle bg-bg-inset p-3 text-xs leading-relaxed text-text-secondary" dir="ltr" tabIndex={0}>{s.value}</pre>
      </section>
    );
  }

  return (
    <section className="card min-w-0 p-4 sm:p-5">
      {title}
      <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-bg-elevated text-2xl font-medium text-text-primary" aria-hidden>D</div>
    </section>
  );
}

/**
 * One generic browse view for the real tools the demo does not simulate in depth: a notice, fixture sections (rows, tables,
 * settings that only change in memory) and buttons that explain that the demo is a sandbox. It never calls anything.
 */
export function ReadOnlyTab({ tab }: { tab: DemoTabId }) {
  const { tr } = useDemo();
  const spec = READONLY_TABS[tab];
  const [values, setValues] = useState<Record<string, string | boolean>>(() => {
    const out: Record<string, string | boolean> = {};
    for (const s of spec?.sections ?? []) if (s.kind === "form") for (const f of s.fields) out[f.id] = f.value;
    return out;
  });
  if (!spec) return null;
  return (
    <div className="space-y-4" data-testid={`demo-readonly-${tab}`}>
      <p className="flex items-start gap-2 text-xs leading-snug text-text-secondary" role="note"><Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /> {tr("demo.ro.note")}</p>
      {spec.sections.map((s, i) => <Section key={i} s={s} tabTitle={tr(`demo.tab.${tab}`)} values={values} set={(id, v) => setValues((p) => ({ ...p, [id]: v }))} />)}
      {spec.actions && (
        <div className="flex flex-wrap gap-2">
          {spec.actions.map((a) => <SandboxButton key={a} label={a} className="btn-primary btn-sm min-h-11 lg:min-h-9" />)}
        </div>
      )}
    </div>
  );
}
