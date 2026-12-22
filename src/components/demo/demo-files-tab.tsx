"use client";

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Download, FilePlus2, Plus, Sparkles, Trash2, UploadCloud } from "lucide-react";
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
  resetDemoFiles,
  toggleDemoFile,
  type DemoFile,
  type DemoFileError,
} from "@/lib/demo-files";
import { translate, type Lang } from "@/lib/i18n-dict";
import { SourceBadge } from "./source-badge";

/** Size shown for a plugin installed from the catalogue (no download happens). */
const CATALOGUE_FILE_BYTES = 1_468_006;

function Switch({ on, label, onToggle, testId }: { on: boolean; label: string; onToggle: () => void; testId: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onToggle}
      data-testid={testId}
      className="-me-1 flex h-11 w-12 shrink-0 items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-300"
    >
      <span className={cn("relative h-6 w-11 rounded-full transition motion-reduce:transition-none", on ? "bg-zinc-200 sf:bg-indigo-400" : "bg-white/15")}>
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all motion-reduce:transition-none sf:bg-indigo-50", on ? "start-[22px]" : "start-0.5")} />
      </span>
    </button>
  );
}

/** Plugins & Mods tab: toggle the server's jars, add temporary files (name and size only), browse the plugin catalogue. */
export function FilesTab({ lang }: { lang: Lang }) {
  const tr = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);
  const [files, setFiles] = useState<DemoFile[]>(resetDemoFiles);
  const [error, setError] = useState<DemoFileError | null>(null);
  const [notice, setNotice] = useState("");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { enabled, total } = enabledCount(files);

  const errorText = (e: DemoFileError) =>
    tr(`demo.files.err.${e}`, { max: e === "tooLarge" ? formatBytes(MAX_DEMO_FILE_BYTES) : e === "tooMany" ? MAX_DEMO_FILES : MAX_DEMO_TEMP_FILES });

  /** Adds files one by one until the first cap is hit; the files added before it are kept. */
  const addMany = (list: { name: string; size: number }[]) => {
    let next = files;
    let err: DemoFileError | null = null;
    let last = "";
    for (const f of list) {
      const r = addDemoFile(next, f);
      if (!r.ok) {
        err = r.error;
        break;
      }
      next = r.files;
      last = r.added.name;
    }
    setFiles(next);
    setError(err);
    setNotice(last ? tr("demo.files.added", { name: last }) : "");
  };

  // Only File.name and File.size are read. The contents are never read, stored or uploaded.
  const take = (picked: FileList | null | undefined) => {
    if (picked && picked.length > 0) addMany(Array.from(picked, (f) => ({ name: f.name, size: f.size })));
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    take(e.dataTransfer.files);
  };
  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    take(e.target.files);
    e.target.value = "";
  };
  const mock = () => {
    const r = createMockFile(files);
    if (r.ok) {
      setFiles(r.files);
      setError(null);
      setNotice(tr("demo.files.added", { name: r.added.name }));
    } else {
      setError(r.error);
      setNotice("");
    }
  };
  const install = (file: string) => {
    const r = addDemoFile(files, { name: jarFileName(file, true), size: CATALOGUE_FILE_BYTES });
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
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card min-w-0 p-4" aria-labelledby="demo-files-title">
          <h2 id="demo-files-title" className="font-semibold text-white">{tr("demo.files.title")}</h2>
          <p className="mt-1 text-sm text-zinc-400">{tr("demo.files.hint")}</p>
          <ul className="glass-violet mt-3 divide-y divide-violet-200/10 rounded-lg" data-testid="demo-files">
            {files.map((f) => {
              const on = isEnabled(f);
              const toggleable = isToggleable(f);
              const { base, suffix } = splitDisabledName(f);
              return (
                <li key={f.id} className="flex min-h-11 items-center justify-between gap-2 px-3 py-1.5" data-testid={`demo-file-${f.id}`}>
                  <div className="min-w-0">
                    <div className={cn("num break-all text-[13px]", !toggleable || on ? "text-zinc-100" : "text-zinc-400 line-through decoration-zinc-400/60")} dir="ltr">
                      {base}
                      {suffix && <span className="inline-block text-ember">{suffix}</span>}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-zinc-400">
                      <span className="num" dir="ltr">{formatBytes(f.size)}</span>
                      {f.temp && <span className="rounded border border-indigo-300/25 bg-indigo-400/10 px-1.5 text-indigo-100">{tr("demo.files.temp")}</span>}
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
                        className="flex h-11 w-11 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-300"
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
        </section>

        <section className="card min-w-0 p-4" aria-labelledby="demo-files-add-title">
          <h2 id="demo-files-add-title" className="font-semibold text-white">{tr("demo.files.addTitle")}</h2>
          <div
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
            className={cn("card-2 mt-3 flex flex-col items-center gap-2 border-dashed px-4 py-6 text-center transition motion-reduce:transition-none", over && "border-indigo-300/60 bg-indigo-400/[0.06]")}
            data-testid="demo-files-drop"
          >
            <UploadCloud className="h-6 w-6 text-zinc-400" aria-hidden />
            <p className="text-sm text-zinc-300">{tr("demo.files.drop")}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className="btn-primary btn-sm min-h-11 lg:min-h-9" onClick={() => input.current?.click()} data-testid="demo-files-add"><FilePlus2 className="h-4 w-4" aria-hidden /> {tr("demo.files.add")}</button>
              <button type="button" className="btn-ghost btn-sm min-h-11 lg:min-h-9" onClick={mock} data-testid="demo-files-mock"><Sparkles className="h-4 w-4" aria-hidden /> {tr("demo.files.mock")}</button>
            </div>
            <input ref={input} type="file" multiple className="sr-only" tabIndex={-1} aria-label={tr("demo.files.pick")} onChange={onPick} />
          </div>
          <p className="mt-3 text-xs leading-snug text-zinc-400" data-testid="demo-files-privacy">{tr("demo.files.privacy")}</p>
          <p className="mt-2 min-h-5 text-sm font-medium text-red-300" role="alert" data-testid="demo-files-error">{error ? errorText(error) : ""}</p>
          <p className="sr-only" role="status" aria-live="polite">{notice}</p>
        </section>
      </div>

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
                      <span className="rounded border border-indigo-300/15 bg-indigo-400/[0.08] px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-zinc-300">{tr(`demo.kind.${a.kind}`)}</span>
                    </div>
                  </div>
                  {has ? (
                    <span className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-indigo-100" data-testid={`demo-addon-installed-${a.id}`}>{tr("demo.files.installed")}</span>
                  ) : (
                    <button type="button" onClick={() => install(a.file)} className="btn-primary btn-sm min-h-11 shrink-0 lg:min-h-9" data-testid={`demo-addon-install-${a.id}`}>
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
