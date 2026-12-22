"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { Download, Plus, Sparkles, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { DEMO_ADDONS, formatBytes, formatDownloads, jarFileName } from "@/lib/demo-sim";
import {
  MAX_DEMO_FILES,
  MAX_DEMO_FILE_BYTES,
  MAX_DEMO_TEMP_FILES,
  addDemoFile,
  createMockFile,
  enabledCount,
  hasAddonFile,
  isEnabled,
  isToggleable,
  removeDemoFile,
  splitDisabledName,
  toggleDemoFile,
  type DemoFile,
  type DemoFileError,
} from "@/lib/demo-files";
import { translate, type Lang } from "@/lib/i18n-dict";
import { SourceBadge } from "./source-badge";

/** Size shown for a plugin installed from the catalogue (no download happens). */
const CATALOGUE_FILE_BYTES = 1_468_006;

export function Switch({ on, label, onToggle, testId, locked = false }: { on: boolean; label: string; onToggle: () => void; testId: string; /** the click only explains that the demo is a sandbox */ locked?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-disabled={locked || undefined}
      onClick={onToggle}
      data-testid={testId}
      className={cn("-me-1 flex h-11 w-12 shrink-0 items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-white/60", locked && "cursor-not-allowed opacity-60")}
    >
      <span className={cn("relative h-6 w-11 rounded-full transition motion-reduce:transition-none", on ? "bg-zinc-200" : "bg-white/15")}>
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all motion-reduce:transition-none", on ? "start-[22px]" : "start-0.5")} />
      </span>
    </button>
  );
}

/**
 * Plugins tab: toggle the server's jars, add a sample file, browse the plugin catalogue. Only names, sizes and the
 * enabled flag exist here; the list is owned by the panel so the Files tab shows the same jars in /plugins.
 */
export function PluginsTab({ lang, files, setFiles, fsTaken }: { lang: Lang; files: DemoFile[]; setFiles: Dispatch<SetStateAction<DemoFile[]>>; /** jar names already used in /plugins by files made in the file manager */ fsTaken?: ReadonlySet<string> }) {
  const tr = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);
  const [error, setError] = useState<DemoFileError | null>(null);
  const [notice, setNotice] = useState("");
  const { enabled, total } = enabledCount(files);

  const errorText = (e: DemoFileError) =>
    tr(`demo.files.err.${e}`, { max: e === "tooLarge" ? formatBytes(MAX_DEMO_FILE_BYTES) : e === "tooMany" ? MAX_DEMO_FILES : MAX_DEMO_TEMP_FILES });

  const apply = (r: ReturnType<typeof addDemoFile>) => {
    if (r.ok) {
      setFiles(r.files);
      setError(null);
      setNotice(tr("demo.files.added", { name: r.added.name }));
    } else {
      setError(r.error);
      setNotice("");
    }
  };

  return (
    <div className="space-y-4">
      <section className="card min-w-0 p-4" aria-labelledby="demo-files-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="demo-files-title" className="font-semibold text-white">{tr("demo.files.title")}</h2>
            <p className="mt-1 text-sm text-zinc-400">{tr("demo.files.hint")}</p>
          </div>
          <button type="button" className="btn-ghost btn-sm min-h-11 lg:min-h-9" onClick={() => apply(createMockFile(files, undefined, fsTaken))} data-testid="demo-files-mock"><Sparkles className="h-4 w-4" aria-hidden /> {tr("demo.files.mock")}</button>
        </div>
        <ul className="glass-violet mt-3 divide-y divide-violet-200/10 rounded-lg" data-testid="demo-files">
          {files.map((f) => {
            const on = isEnabled(f);
            const toggleable = isToggleable(f);
            const { base, suffix } = splitDisabledName(f);
            return (
              <li key={f.id} className="flex min-h-11 items-center justify-between gap-2 px-3 py-1.5" data-testid={`demo-file-${f.id}`}>
                <div className="min-w-0">
                  <div className={cn("num break-all text-[13px]", !toggleable || on ? "text-zinc-100" : "text-zinc-300 line-through decoration-zinc-400/60")} dir="ltr">
                    {base}
                    {suffix && <span className="inline-block text-ember">{suffix}</span>}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-zinc-400">
                    <span className="num" dir="ltr">{formatBytes(f.size)}</span>
                    {f.temp && <span className="rounded border border-white/15 bg-white/[0.06] px-1.5 text-zinc-200">{tr("demo.fm.temp")}</span>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {f.temp && (
                    <button
                      type="button"
                      onClick={() => {
                        setFiles((l) => removeDemoFile(l, f.id));
                        setError(null);
                      }}
                      aria-label={tr("demo.files.remove", { name: f.name })}
                      data-testid={`demo-file-remove-${f.id}`}
                      className="flex h-11 w-11 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white/60"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  )}
                  {toggleable && <Switch on={on} label={f.name} onToggle={() => setFiles((l) => toggleDemoFile(l, f.id))} testId={`demo-file-toggle-${f.id}`} />}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="num mt-2 text-xs text-zinc-400" aria-live="polite" data-testid="demo-files-summary">{tr("demo.files.summary", { on: enabled, total })}</p>
        <p className="mt-2 text-xs leading-snug text-zinc-400" data-testid="demo-plugins-privacy">{tr("demo.files.pluginsPrivacy")}</p>
        <p className="mt-2 min-h-5 text-sm font-medium text-red-300" role="alert" data-testid="demo-plugins-error">{error ? errorText(error) : ""}</p>
        <p className="sr-only" role="status" aria-live="polite">{notice}</p>
      </section>

      <section aria-labelledby="demo-browse-title" className="space-y-3">
        <div>
          <h2 id="demo-browse-title" className="font-semibold text-white">{tr("demo.files.browse")}</h2>
          <p className="text-sm text-zinc-400">{tr("demo.files.browseHint")}</p>
        </div>
        <ul className="grid gap-3 md:grid-cols-2" data-testid="demo-addons">
          {DEMO_ADDONS.map((a) => {
            const has = hasAddonFile(files, a.file);
            return (
              <li key={a.id} className="card flex min-w-0 flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold text-white">{a.name}</h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                      <SourceBadge source={a.source} />
                      <span className="inline-flex items-center gap-1"><Download className="h-3 w-3" aria-hidden />{formatDownloads(a.downloads)}</span>
                      <span className="rounded border border-white/10 bg-white/[0.06] px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-zinc-300">{tr(`demo.kind.${a.kind}`)}</span>
                    </div>
                  </div>
                  {has ? (
                    <span className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-zinc-100" data-testid={`demo-addon-installed-${a.id}`}>{tr("demo.files.installed")}</span>
                  ) : (
                    <button type="button" onClick={() => apply(addDemoFile(files, { name: jarFileName(a.file, true), size: CATALOGUE_FILE_BYTES }, undefined, fsTaken))} className="btn-primary btn-sm min-h-11 shrink-0 lg:min-h-9" data-testid={`demo-addon-install-${a.id}`}>
                      <Plus className="h-4 w-4" aria-hidden /> {tr("demo.files.install")}
                    </button>
                  )}
                </div>
                <p className="line-clamp-2 text-sm leading-snug text-zinc-400">{tr(`demo.addon.${a.id}.d`)}</p>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
