"use client";

import { useMemo, useRef, useState, type DragEvent } from "react";
import { Download, FileArchive, Package, Plus, Check, UploadCloud } from "lucide-react";
import { cn } from "@/lib/utils";
import { COLOR_CODES, parseMotd } from "@/lib/motd";
import {
  DEFAULT_DEMO_MOTD,
  DEMO_ADDONS,
  DEMO_PACKS,
  DEMO_PLAYERS,
  DEMO_MAX_PLAYERS,
  MOTD_MAX,
  MOTD_PRESETS,
  formatDownloads,
  jarFileName,
  netherCalc,
  previewPackFile,
  smartRestartPreview,
  type DemoSource,
  type NetherMode,
  type PackPreview,
} from "@/lib/demo-sim";

function SourceBadge({ source }: { source: DemoSource }) {
  return (
    <span className="inline-flex items-center rounded-full border border-indigo-300/25 bg-indigo-400/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-100">
      {source}
    </span>
  );
}

/* ── Plugins & Mods ────────────────────────────────────────────────────── */

type Installed = Record<string, boolean>; // id -> enabled (absent = not installed)

export function AddonsTab() {
  const [installed, setInstalled] = useState<Installed>({ luckperms: true });
  const count = Object.keys(installed).length;
  return (
    <div className="space-y-3">
      <p className="text-sm text-zinc-400">Browse Modrinth and CurseForge, install in one click, then switch any jar on or off. Nothing here touches a real server.</p>
      <ul className="grid gap-3 md:grid-cols-2" data-testid="demo-addons">
        {DEMO_ADDONS.map((a) => {
          const on = installed[a.id];
          const has = on !== undefined;
          return (
            <li key={a.id} className="card flex min-w-0 flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate font-semibold text-white">{a.name}</h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                    <SourceBadge source={a.source} />
                    <span className="inline-flex items-center gap-1"><Download className="h-3 w-3" />{formatDownloads(a.downloads)}</span>
                    <span className="rounded border border-indigo-300/15 bg-indigo-400/[0.08] px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-zinc-300">{a.kind}</span>
                  </div>
                </div>
                {has ? (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={`${a.name} ${on ? "enabled" : "disabled"}`}
                    onClick={() => setInstalled((s) => ({ ...s, [a.id]: !s[a.id] }))}
                    className="-me-1 flex h-11 w-12 shrink-0 items-center justify-center"
                  >
                    <span className={cn("relative h-6 w-11 rounded-full transition motion-reduce:transition-none", on ? "bg-indigo-400" : "bg-white/15")}>
                      <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-indigo-50 shadow transition-all motion-reduce:transition-none", on ? "start-[22px]" : "start-0.5")} />
                    </span>
                  </button>
                ) : (
                  <button type="button" onClick={() => setInstalled((s) => ({ ...s, [a.id]: true }))} className="btn-primary btn-sm min-h-11 shrink-0 lg:min-h-9">
                    <Plus className="h-4 w-4" /> Install
                  </button>
                )}
              </div>
              <p className="line-clamp-2 text-sm leading-snug text-zinc-400">{a.description}</p>
              {has && (
                <div className={cn("num truncate text-[12px]", on ? "text-zinc-300" : "text-zinc-500")} dir="ltr" data-testid={`demo-file-${a.id}`}>
                  {jarFileName(a.file, on)}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="num text-xs text-zinc-500">{count} installed. Changes apply on restart.</p>
    </div>
  );
}

/* ── Resource packs ────────────────────────────────────────────────────── */

export function PacksTab() {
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
              <h3 className="flex min-w-0 items-center gap-2 font-semibold text-white"><Package className="h-4 w-4 shrink-0 text-ice" /><span className="truncate">{p.name}</span></h3>
              <SourceBadge source={p.source} />
            </div>
            <p className="line-clamp-2 text-sm leading-snug text-zinc-400">{p.description}</p>
            <div className="mt-auto flex items-center justify-between gap-2 text-xs text-zinc-500">
              <span className="inline-flex items-center gap-1"><Download className="h-3 w-3" />{formatDownloads(p.downloads)} · {p.size}</span>
              <button type="button" onClick={() => setActive(active === p.id ? null : p.id)} className={cn("min-h-11 rounded-xl px-3 text-sm font-semibold transition lg:min-h-9", active === p.id ? "border border-indigo-300/30 bg-indigo-400/[0.14] text-indigo-50" : "btn-primary")}>
                {active === p.id ? <span className="inline-flex items-center gap-1"><Check className="h-4 w-4" /> Active</span> : "Use pack"}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn("card-2 flex flex-col items-center gap-2 border-dashed px-4 py-8 text-center transition motion-reduce:transition-none", over && "border-indigo-300/60 bg-indigo-400/[0.06]")}
        data-testid="demo-dropzone"
      >
        <UploadCloud className="h-6 w-6 text-zinc-400" />
        <p className="text-sm text-zinc-300">Drop a .zip resource pack here to preview it</p>
        <p className="text-xs text-zinc-500">Only the file name and size are read. Nothing is uploaded.</p>
        <button type="button" className="btn-ghost btn-sm min-h-11 lg:min-h-9" onClick={() => input.current?.click()}>Choose file</button>
        <input ref={input} type="file" accept=".zip,application/zip" className="sr-only" tabIndex={-1} aria-label="Choose a resource pack zip" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {preview && (
        <div className={cn("card-2 flex min-w-0 items-start gap-3 p-4", preview.ok ? "border-white/20" : "border-red-500/30")} role="status" data-testid="demo-pack-preview">
          <FileArchive className={cn("mt-0.5 h-5 w-5 shrink-0", preview.ok ? "text-zinc-200" : "text-red-300")} />
          <div className="min-w-0">
            <div className="num truncate text-sm font-semibold text-white" dir="ltr">{preview.name} <span className="font-normal text-zinc-500">· {preview.sizeLabel}</span></div>
            <p className={cn("mt-0.5 text-sm", preview.ok ? "text-zinc-400" : "text-red-300")}>{preview.message}</p>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Visual settings & MOTD studio ─────────────────────────────────────── */

export function MotdTab() {
  const [text, setText] = useState(DEFAULT_DEMO_MOTD);
  const segs = useMemo(() => parseMotd(text), [text]);
  const add = (code: string) => setText((t) => (t + `&${code}`).slice(0, MOTD_MAX));
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-3">
        <label htmlFor="demo-motd" className="eyebrow">MOTD (use &amp; colour codes)</label>
        <input id="demo-motd" className="input num w-full" dir="ltr" maxLength={MOTD_MAX} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Colour codes">
          {COLOR_CODES.map((c) => (
            <button key={c.code} type="button" onClick={() => add(c.code)} title={`&${c.code} ${c.name}`} aria-label={`Insert colour &${c.code} ${c.name}`} className="flex h-9 w-9 items-center justify-center rounded-lg border border-line text-[11px] font-semibold lg:h-8 lg:w-8" style={{ backgroundColor: c.hex, color: ["0", "1", "2", "3", "4", "5", "8"].includes(c.code) ? "#fff" : "#000" }}>
              {c.code}
            </button>
          ))}
          <button type="button" onClick={() => add("l")} className="btn-ghost btn-sm min-h-9 font-semibold">&amp;l Bold</button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {MOTD_PRESETS.map((p) => <button key={p.label} type="button" className="tab-pill min-h-11 sm:min-h-10" onClick={() => setText(p.value)}>{p.label}</button>)}
        </div>
      </div>
      <div>
        <div className="eyebrow mb-2">Server list preview</div>
        <div className="rounded-xl border border-line bg-[#1a1a1a] p-3" data-testid="demo-motd-preview">
          <div className="flex items-center justify-between gap-2 text-[13px] text-white"><span className="truncate">Demo SMP</span><span className="num text-xs text-zinc-400">{DEMO_PLAYERS.length}/{DEMO_MAX_PLAYERS}</span></div>
          <div className="num break-words text-[13px] leading-snug" dir="ltr">
            {segs.length === 0 ? <span className="text-zinc-600">(empty)</span> : segs.map((s, n) => (
              <span key={n} style={{ color: s.color, fontWeight: s.bold ? 700 : 400, fontStyle: s.italic ? "italic" : "normal", textDecoration: [s.underline && "underline", s.strike && "line-through"].filter(Boolean).join(" ") || undefined }}>{s.text}</span>
            ))}
          </div>
        </div>
        <p className="num mt-2 text-xs text-zinc-500">{text.length}/{MOTD_MAX} characters</p>
      </div>
    </div>
  );
}

/* ── Minecraft tools ───────────────────────────────────────────────────── */

export function ToolsTab() {
  const [mode, setMode] = useState<NetherMode>("toNether");
  const [x, setX] = useState("1200");
  const [z, setZ] = useState("-800");
  const out = netherCalc(mode, x, z);
  const [time, setTime] = useState("04:00");
  const [warn, setWarn] = useState(5);
  const steps = smartRestartPreview(time, warn);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="card min-w-0 p-4" aria-labelledby="demo-nether">
        <h3 id="demo-nether" className="font-semibold text-white">Nether coordinate calculator</h3>
        <div role="tablist" aria-label="Direction" className="mt-3 grid grid-cols-2 gap-1 rounded-lg border border-indigo-300/15 bg-indigo-400/[0.05] p-1 text-sm">
          {([["toNether", "Overworld to Nether"], ["toOverworld", "Nether to Overworld"]] as const).map(([v, label]) => (
            <button key={v} type="button" role="tab" aria-selected={mode === v} onClick={() => setMode(v)} className={cn("min-h-10 rounded-md px-2 transition motion-reduce:transition-none", mode === v ? "border border-indigo-300/30 bg-indigo-400/[0.14] text-indigo-50" : "border border-transparent text-zinc-400 hover:bg-indigo-400/[0.08] hover:text-indigo-100")}>{label}</button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          {([["X", x, setX], ["Z", z, setZ]] as const).map(([l, v, set]) => (
            <label key={l} className="block min-w-0">
              <span className="eyebrow">{l}</span>
              <input className="input num mt-1 w-full" inputMode="numeric" dir="ltr" value={v} onChange={(e) => set(e.target.value)} aria-invalid={netherCalc(mode, l === "X" ? v : x, l === "Z" ? v : z) === null} />
            </label>
          ))}
        </div>
        <div className="card-2 mt-3 px-3 py-2.5">
          <div className="eyebrow">{mode === "toNether" ? "Nether" : "Overworld"}</div>
          <div className="num text-lg font-semibold text-ice" dir="ltr" data-testid="demo-nether-out">{out ?? "enter numbers"}</div>
        </div>
      </section>
      <section className="card min-w-0 p-4" aria-labelledby="demo-restart">
        <h3 id="demo-restart" className="font-semibold text-white">Smart Restart preview</h3>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="block min-w-0">
            <span className="eyebrow">Restart at</span>
            <input className="input num mt-1 w-full" dir="ltr" value={time} onChange={(e) => setTime(e.target.value)} placeholder="04:00" aria-invalid={steps === null} />
          </label>
          <label className="block min-w-0">
            <span className="eyebrow">Warn players</span>
            <select className="input mt-1 w-full" value={warn} onChange={(e) => setWarn(Number(e.target.value))}>
              {[1, 5, 10, 15].map((n) => <option key={n} value={n}>{n} min before</option>)}
            </select>
          </label>
        </div>
        <ol className="mt-3 space-y-1.5" data-testid="demo-restart-steps">
          {steps ? steps.map((s) => (
            <li key={s.at + s.text} className="card-2 flex items-start gap-3 px-3 py-2 text-sm">
              <span className="num shrink-0 text-ice" dir="ltr">{s.at}</span>
              <span className="min-w-0 text-zinc-300">{s.text}</span>
            </li>
          )) : <li className="text-sm text-zinc-500">Enter a time like 04:00.</li>}
        </ol>
      </section>
    </div>
  );
}
