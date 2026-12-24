"use client";

import { useMemo, useRef, useState, type DragEvent } from "react";
import { Download, FileArchive, Package, Check, UploadCloud } from "lucide-react";
import { cn } from "@/lib/utils";
import { COLOR_CODES, parseMotd } from "@/lib/motd";
import { translate, type Lang } from "@/lib/i18n-dict";
import { NetherConverter } from "./nether-converter";
import { SourceBadge } from "./source-badge";
import {
  DEFAULT_DEMO_MOTD,
  DEMO_PACKS,
  DEMO_PLAYERS,
  DEMO_MAX_PLAYERS,
  MOTD_MAX,
  MOTD_PRESETS,
  MAX_PACK_BYTES,
  formatBytes,
  formatDownloads,
  insertMotdCode,
  swatchTextColor,
  previewPackFile,
  smartRestartPreview,
  type PackPreview,
} from "@/lib/demo-sim";

/* ── Resource packs ────────────────────────────────────────────────────── */

export function PacksTab({ lang }: { lang: Lang }) {
  const tr = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);
  const [active, setActive] = useState<string | null>(null);
  const [preview, setPreview] = useState<PackPreview | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const take = (f: File | undefined) => {
    if (f) setPreview(previewPackFile({ name: f.name, size: f.size }));
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    take(e.dataTransfer.files[0]);
  };

  return (
    <div className="space-y-4">
      <ul className="grid gap-3 md:grid-cols-3" data-testid="demo-packs">
        {DEMO_PACKS.map((p) => (
          <li key={p.id} className="card flex min-w-0 flex-col gap-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex min-w-0 items-center gap-2 font-semibold text-text-primary"><Package className="h-4 w-4 shrink-0 text-accent-primary" /><span className="truncate">{p.name}</span></h3>
              <SourceBadge source={p.source} />
            </div>
            <p className="line-clamp-2 text-sm leading-snug text-text-secondary">{tr(`demo.pack.${p.id}.d`)}</p>
            <div className="mt-auto flex items-center justify-between gap-2 text-xs text-text-secondary">
              <span className="inline-flex items-center gap-1"><Download className="h-3 w-3" />{formatDownloads(p.downloads)} · {p.size}</span>
              <button type="button" onClick={() => setActive(active === p.id ? null : p.id)} className={cn("min-h-11 rounded-xl px-3 text-sm font-semibold transition lg:min-h-9", active === p.id ? "border border-border-subtle bg-bg-elevated text-text-primary" : "btn-primary")}>
                {active === p.id ? <span className="inline-flex items-center gap-1"><Check className="h-4 w-4" aria-hidden /> {tr("demo.pack.active")}</span> : tr("demo.pack.use")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn("card-2 flex flex-col items-center gap-2 border-dashed px-4 py-8 text-center transition motion-reduce:transition-none", over && "border-border-strong bg-bg-elevated")}
        data-testid="demo-dropzone"
      >
        <UploadCloud className="h-6 w-6 text-text-secondary" />
        <p className="text-sm text-text-secondary">{tr("demo.pack.drop")}</p>
        <p className="text-xs text-text-secondary">{tr("demo.pack.only")}</p>
        <button type="button" className="btn-ghost btn-sm min-h-11 lg:min-h-9" onClick={() => input.current?.click()}>{tr("demo.pack.choose")}</button>
        <input ref={input} type="file" accept=".zip,application/zip" className="sr-only" tabIndex={-1} aria-label={tr("demo.pack.pick")} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {preview && (
        <div className={cn("card-2 flex min-w-0 items-start gap-3 p-4", preview.ok ? "border-border-subtle" : "border-status-offline/30")} role="status" data-testid="demo-pack-preview">
          <FileArchive className={cn("mt-0.5 h-5 w-5 shrink-0", preview.ok ? "text-text-primary" : "text-status-offline")} />
          <div className="min-w-0">
            <div className="num truncate text-sm font-semibold text-text-primary" dir="ltr">{preview.name} <span className="font-normal text-text-secondary">· {preview.sizeLabel}</span></div>
            <p className={cn("mt-0.5 text-sm", preview.ok ? "text-text-secondary" : "text-status-offline")}>{tr(`demo.pack.${preview.reason}`, { max: formatBytes(MAX_PACK_BYTES) })}</p>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Visual settings & MOTD studio ─────────────────────────────────────── */

const FORMAT_SWATCHES = ["l", "o", "n", "m", "r"] as const;

export function MotdTab({ lang }: { lang: Lang }) {
  const tr = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);
  const [text, setText] = useState(DEFAULT_DEMO_MOTD);
  const segs = useMemo(() => parseMotd(text), [text]);
  const field = useRef<HTMLInputElement>(null);
  const sel = useRef<{ start: number | null; end: number | null }>({ start: null, end: null });
  const remember = () => {
    sel.current = { start: field.current?.selectionStart ?? null, end: field.current?.selectionEnd ?? null };
  };
  const add = (code: string) => {
    const r = insertMotdCode(text, code, sel.current.start, sel.current.end);
    setText(r.value);
    sel.current = { start: r.caret, end: r.caret };
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(r.caret, r.caret);
    });
  };
  const swatch = "flex h-11 w-11 items-center justify-center rounded-lg border border-border-subtle text-[11px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-primary lg:h-9 lg:w-9";
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="min-w-0 space-y-3">
        <label htmlFor="demo-motd" className="eyebrow">{tr("demo.motd.label")}</label>
        <input id="demo-motd" ref={field} className="input num w-full" dir="ltr" maxLength={MOTD_MAX} value={text} onChange={(e) => setText(e.target.value)} onSelect={remember} onBlur={remember} spellCheck={false} data-testid="demo-motd-input" />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr("demo.motd.colours")}>
          {COLOR_CODES.map((c) => (
            <button key={c.code} type="button" onClick={() => add(`&${c.code}`)} title={`&${c.code} ${tr(`demo.color.${c.code}`)}`} aria-label={tr("demo.motd.colourCode", { code: c.code, name: tr(`demo.color.${c.code}`) })} data-testid={`demo-motd-colour-${c.code}`} className={swatch} style={{ backgroundColor: c.hex, color: swatchTextColor(c.hex) }}>
              {c.code}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr("demo.motd.formats")}>
          {FORMAT_SWATCHES.map((f) => (
            <button key={f} type="button" onClick={() => add(`&${f}`)} aria-label={tr("demo.motd.formatCode", { code: f, name: tr(`demo.fmt.${f}`) })} title={`&${f} ${tr(`demo.fmt.${f}`)}`} data-testid={`demo-motd-format-${f}`} className="btn-ghost btn-sm min-h-11 font-semibold lg:min-h-9"><span dir="ltr">&amp;{f}</span> {tr(`demo.fmt.${f}`)}</button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr("demo.motd.presets")}>
          {MOTD_PRESETS.map((p, i) => <button key={p.label} type="button" className="tab-pill min-h-11 sm:min-h-10" onClick={() => setText(p.value)}>{tr(`demo.motd.preset.${i}`)}</button>)}
        </div>
      </div>
      <div className="min-w-0">
        <div className="eyebrow mb-2">{tr("demo.motd.preview")}</div>
        <div className="rounded-xl border border-border-subtle bg-bg-inset p-3" data-testid="demo-motd-preview" aria-live="polite">
          <div className="flex items-center justify-between gap-2 text-[13px] text-text-primary"><span className="truncate">Demo SMP</span><span className="num text-xs text-text-secondary" dir="ltr">{DEMO_PLAYERS.length}/{DEMO_MAX_PLAYERS}</span></div>
          <div className="num break-words text-[13px] leading-snug" dir="ltr">
            {segs.length === 0 ? <span className="text-text-secondary">{tr("demo.motd.empty")}</span> : segs.map((s, n) => (
              <span key={n} style={{ color: s.color, fontWeight: s.bold ? 700 : 400, fontStyle: s.italic ? "italic" : "normal", textDecoration: [s.underline && "underline", s.strike && "line-through"].filter(Boolean).join(" ") || undefined }}>{s.text}</span>
            ))}
          </div>
        </div>
        <p className="num mt-2 text-xs text-text-secondary" data-testid="demo-motd-count">{tr("demo.motd.count", { n: text.length, max: MOTD_MAX })}</p>
      </div>
    </div>
  );
}

/* ── Minecraft tools ───────────────────────────────────────────────────── */

export function ToolsTab({ lang }: { lang: Lang }) {
  const [time, setTime] = useState("04:00");
  const [warn, setWarn] = useState(5);
  const steps = smartRestartPreview(time, warn);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="card min-w-0 p-4" aria-labelledby="demo-nether">
        <h3 id="demo-nether" className="font-semibold text-text-primary">{translate(lang, "demo.nether.title")}</h3>
        <div className="mt-3">
          <NetherConverter lang={lang} />
        </div>
      </section>
      <section className="card min-w-0 p-4" aria-labelledby="demo-restart">
        <h3 id="demo-restart" className="font-semibold text-text-primary">{translate(lang, "demo.rs.title")}</h3>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="block min-w-0">
            <span className="eyebrow">{translate(lang, "demo.rs.at")}</span>
            <input className="input num mt-1 w-full" dir="ltr" value={time} onChange={(e) => setTime(e.target.value)} placeholder="04:00" aria-invalid={steps === null} />
          </label>
          <label className="block min-w-0">
            <span className="eyebrow">{translate(lang, "demo.rs.warn")}</span>
            <select className="input mt-1 w-full" value={warn} onChange={(e) => setWarn(Number(e.target.value))}>
              {[1, 5, 10, 15].map((n) => <option key={n} value={n}>{translate(lang, "demo.rs.minBefore", { n })}</option>)}
            </select>
          </label>
        </div>
        <ol className="mt-3 space-y-1.5" data-testid="demo-restart-steps">
          {steps ? steps.map((s) => (
            <li key={s.at + s.kind} className="card-2 flex items-start gap-3 px-3 py-2 text-sm">
              <span className="num shrink-0 text-accent-primary" dir="ltr">{s.at}</span>
              <span className="min-w-0 text-text-secondary">{translate(lang, `demo.rs.step.${s.kind}`, { n: s.minutes })}</span>
            </li>
          )) : <li className="text-sm text-text-secondary">{translate(lang, "demo.rs.enter")}</li>}
        </ol>
      </section>
    </div>
  );
}
