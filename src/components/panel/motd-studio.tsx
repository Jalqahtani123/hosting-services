"use client";

import { useEffect, useRef, useState } from "react";
import { AlignCenter, Palette, Redo2, RotateCcw, Save, Undo2, Wand2 } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { readMotd, saveMotd } from "@/actions/tools";
import {
  BEDROCK_NAME_MAX, COLOR_CODES, FORMAT_CODES, MOTD_LINE_MAX, MOTD_LINE_WARN, MOTD_TEMPLATES, MOTD_TOTAL_MAX, centerLine, fillTemplate, fromBedrockServerName, fromPropertiesMotd, gradientText,
  historyInit, historyPush, historyRedo, historySeal, historyUndo, insertCode, motdVisibleLength, validateMotd, type MotdLines,
} from "@/lib/motd";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import { PanelCard, ToolHeader } from "./tool-header";
import { MotdPreview } from "./motd-preview";

/** Room for a full line of visible characters with a two-character code in front of each one. */
const MOTD_INPUT_MAX = MOTD_LINE_MAX * 3 + 16;

type Sel = { start: number; end: number } | null;

/** Black or white, whichever reads better on a colour swatch. */
function swatchInk(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.55 ? "#000000" : "#ffffff";
}

export function MotdStudioTool({ serverId, serverName, iconUrl, players, maxPlayers, edition = "JAVA", bedrockEnabled = false }: { serverId: string; serverName: string; iconUrl: string; players: number; maxPlayers: number; edition?: "JAVA" | "BEDROCK"; bedrockEnabled?: boolean }) {
  const { t } = useT();
  const { run, pending } = useAction();
  const bedrock = edition === "BEDROCK";
  const initial: MotdLines = bedrock ? [serverName, ""] : ["&aWelcome to &l" + serverName, "&7Survival &8• &ePvP &8• &bEvents"];
  const [hist, setHist] = useState(() => historyInit(initial));
  const [saved, setSaved] = useState<MotdLines>(initial);
  const [active, setActive] = useState<0 | 1>(0);
  const [view, setView] = useState<"java" | "bedrock">(bedrock ? "bedrock" : "java");
  const [grad, setGrad] = useState({ text: serverName, from: "#55FFFF", to: "#FF55FF", bold: true });
  const refs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];
  const lines = hist.present;

  useEffect(() => {
    void readMotd(serverId).then((r) => {
      if (!r.ok || !r.data) return;
      const l = bedrock ? fromBedrockServerName(r.data) : fromPropertiesMotd(r.data);
      setHist(historyInit(l));
      setSaved(l);
    });
  }, [serverId, bedrock]);

  /** Last known selection per line; null until the user has put a cursor in that line. */
  const sel = useRef<[Sel, Sel]>([null, null]);
  const remember = (i: 0 | 1) => {
    const el = refs[i].current;
    if (el && el.selectionStart !== null) sel.current[i] = { start: el.selectionStart, end: el.selectionEnd ?? el.selectionStart };
  };
  const setLine = (i: 0 | 1, value: string, typing = false) => setHist((h) => historyPush(h, i === 0 ? [value, h.present[1]] : [h.present[0], value], typing));

  function insert(code: string) {
    const el = refs[active].current;
    const at = sel.current[active];
    const r = insertCode(lines[active], code, at?.start ?? null, at?.end ?? null);
    setLine(active, r.value);
    sel.current[active] = { start: r.caret, end: r.caret };
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(r.caret, r.caret);
    });
  }

  const undo = () => setHist(historyUndo);
  const redo = () => setHist(historyRedo);
  const dirty = lines[0] !== saved[0] || lines[1] !== saved[1];
  const problems = validateMotd(lines[0], lines[1], edition);
  const total = motdVisibleLength(lines[0]) + motdVisibleLength(lines[1]);
  const lineMax = bedrock ? BEDROCK_NAME_MAX : MOTD_LINE_MAX;
  const counterTone = (n: number) => (n > lineMax ? "text-status-offline" : n >= MOTD_LINE_WARN ? "text-status-pending" : "text-text-secondary");
  const lineCount = bedrock ? 1 : 2;
  /** Announced to screen readers only when a line crosses a threshold, not on every keystroke. */
  const announce = lines
    .slice(0, lineCount)
    .map((l, i) => {
      const n = motdVisibleLength(l);
      return n > lineMax ? t("panel.tools.motd.overLine", { n: i + 1 }) : n >= MOTD_LINE_WARN ? t("panel.tools.motd.nearLine", { n: i + 1 }) : "";
    })
    .filter(Boolean)
    .join(" ");
  const iconBtn = "btn-ghost btn-sm min-h-11 min-w-11 inline-flex items-center gap-1 disabled:opacity-40";

  return (
    <div className="space-y-5">
      <ToolHeader icon={<Palette className="h-5 w-5" />} title={t("panel.tool.motd")}>
        {t("panel.tools.motd.sub")}
      </ToolHeader>
      <PanelCard className="space-y-4">
        <p className="sr-only" role="status" aria-live="polite">{announce}</p>
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="label">{t("panel.tools.motd.preview")}</span>
            {bedrockEnabled && !bedrock && (
              <div role="group" aria-label={t("panel.tools.motd.viewAs")} className="mb-1 inline-flex overflow-hidden rounded-lg border border-border-subtle">
                {(["java", "bedrock"] as const).map((v) => (
                  <button key={v} aria-pressed={view === v} onClick={() => setView(v)} className={cn("min-h-11 px-3 text-xs sm:min-h-8", view === v ? "bg-accent-primary/20 text-text-primary" : "text-text-secondary hover:text-text-primary")}>
                    {t(`panel.tools.motd.view.${v}`)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <MotdPreview lines={lines} edition={view} serverName={serverName} iconUrl={iconUrl} players={players} maxPlayers={maxPlayers} />
          {bedrock && <p className="mt-1 text-xs text-text-secondary">{t("panel.tools.motd.bedrockOnly")}</p>}
          {!bedrock && view === "bedrock" && <p className="mt-1 text-xs text-text-secondary">{t("panel.tools.motd.bedrockView")}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={t("panel.tools.motd.history")}>
          <button className={iconBtn} disabled={!hist.past.length} onClick={undo} aria-keyshortcuts="Control+Z Meta+Z"><Undo2 className="h-4 w-4" /> {t("panel.tools.motd.undo")}</button>
          <button className={iconBtn} disabled={!hist.future.length} onClick={redo} aria-keyshortcuts="Control+Y Meta+Shift+Z"><Redo2 className="h-4 w-4" /> {t("panel.tools.motd.redo")}</button>
          <button className={iconBtn} disabled={!dirty} onClick={() => setHist((h) => historyPush(h, saved))}><RotateCcw className="h-4 w-4" /> {t("panel.tools.motd.revert")}</button>
          {dirty && <span className="text-xs text-status-pending">{t("panel.tools.motd.unsaved")}</span>}
        </div>

        {!bedrock && (
          <div>
            <span className="label">{t("panel.tools.motd.templates")}</span>
            <div className="flex flex-wrap gap-1.5">
              {MOTD_TEMPLATES.map((tpl) => (
                <button key={tpl.id} className="btn-ghost btn-sm min-h-11 min-w-11" onClick={() => setHist((h) => historyPush(h, fillTemplate(tpl, serverName)))}>{t(`panel.tools.motd.tpl.${tpl.id}`)}</button>
              ))}
            </div>
            <p className="mt-1 text-xs text-text-secondary">{t("panel.tools.motd.tplNote")}</p>
          </div>
        )}

        {([0, 1] as const).slice(0, lineCount).map((i) => {
          const n = motdVisibleLength(lines[i]);
          return (
            <label key={i} className="block">
              <span className="label flex flex-wrap justify-between gap-x-2">
                {bedrock ? t("panel.tools.motd.serverName") : t("panel.tools.motd.line", { n: i + 1 })}
                <span className={cn("normal-case tracking-normal", counterTone(n))}>{t("panel.tools.motd.chars", { n, max: lineMax })}</span>
              </span>
              <span className="flex gap-2">
                <input
                  ref={refs[i]}
                  dir="ltr" className={cn("input min-w-0 flex-1 text-start font-mono", active === i && "border-accent-primary/60", n > lineMax && "border-status-offline")}
                  value={lines[i]}
                  maxLength={MOTD_INPUT_MAX}
                  aria-invalid={n > lineMax}
                  onFocus={() => setActive(i)}
                  onSelect={() => remember(i)}
                  onKeyUp={() => remember(i)}
                  onBlur={() => { remember(i); setHist(historySeal); }}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); setHist(e.shiftKey ? historyRedo : historyUndo); }
                    else if (e.ctrlKey && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
                  }}
                  onChange={(e) => setLine(i, e.target.value, true)}
                />
                {!bedrock && <button className="btn-ghost btn-sm min-h-11 min-w-11 shrink-0" aria-label={t("panel.tools.motd.center", { n: i + 1 })} title={t("panel.tools.motd.center", { n: i + 1 })} onClick={() => setLine(i, centerLine(lines[i]))}><AlignCenter className="h-4 w-4" /></button>}
              </span>
            </label>
          );
        })}
        {!bedrock && (
          <p className={cn("text-xs", total > MOTD_TOTAL_MAX ? "text-status-offline" : "text-text-secondary")}>
            {t("panel.tools.motd.total", { n: total, max: MOTD_TOTAL_MAX })} · {t("panel.tools.motd.limitNote", { max: MOTD_LINE_MAX })}
          </p>
        )}

        {!bedrock && (
          <div>
            <span className="label">{t("panel.tools.motd.colorsInto", { n: active + 1 })}</span>
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8" role="group" aria-label={t("panel.tools.motd.legend")}>
              {COLOR_CODES.map((c) => (
                <button key={c.code} title={`${t(`panel.tools.motd.color.${c.code}`)} (&${c.code})`} aria-label={`${t(`panel.tools.motd.color.${c.code}`)} (&${c.code})`} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(`&${c.code}`)} className="flex min-h-11 flex-col items-center justify-center rounded-md border border-border-strong px-1 text-[10px] leading-tight sm:min-h-10" style={{ background: c.hex }}>
                  <bdi dir="ltr" className="font-mono text-xs font-semibold" style={{ color: swatchInk(c.hex) }}>&amp;{c.code}</bdi>
                  <span className="max-w-full truncate" style={{ color: swatchInk(c.hex) }}>{t(`panel.tools.motd.color.${c.code}`)}</span>
                </button>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {FORMAT_CODES.map((f) => (
                <button key={f.code} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(`&${f.code}`)} className="min-h-11 rounded-md border border-border-subtle bg-bg-elevated px-2 py-1 font-mono text-xs text-text-primary hover:border-border-strong sm:min-h-0">
                  <bdi dir="ltr">&amp;{f.code}</bdi> {t(`panel.tools.motd.fmt.${f.code}`)}
                </button>
              ))}
            </div>
          </div>
        )}

        {!bedrock && (
          <div className="rounded-xl border border-border-subtle p-3">
            <span className="label flex items-center gap-1"><Wand2 className="h-3.5 w-3.5" /> {t("panel.tools.motd.gradient")}</span>
            <div className="flex flex-wrap items-center gap-2">
              <input className="input max-w-56" dir="ltr" value={grad.text} onChange={(e) => setGrad({ ...grad, text: e.target.value })} aria-label={t("panel.tools.motd.gradText")} />
              <input type="color" value={grad.from} onChange={(e) => setGrad({ ...grad, from: e.target.value })} className="h-11 w-11 rounded bg-transparent sm:h-9 sm:w-10" aria-label={t("panel.tools.motd.from")} />
              <input type="color" value={grad.to} onChange={(e) => setGrad({ ...grad, to: e.target.value })} className="h-11 w-11 rounded bg-transparent sm:h-9 sm:w-10" aria-label={t("panel.tools.motd.to")} />
              <label className="flex min-h-11 items-center gap-1 text-xs text-text-secondary sm:min-h-0"><input type="checkbox" checked={grad.bold} onChange={(e) => setGrad({ ...grad, bold: e.target.checked })} /> {t("panel.tools.motd.bold")}</label>
              <button className="btn-ghost btn-sm min-h-11 min-w-11" onClick={() => setLine(active, gradientText(grad.text, grad.from, grad.to, grad.bold))}>
                {t("panel.tools.motd.useOn", { n: active + 1 })}
              </button>
            </div>
            <p className="mt-1 text-xs text-text-secondary">{t("panel.tools.motd.gradNote")}</p>
          </div>
        )}

        {problems.length > 0 && (
          <p role="alert" className="text-sm text-status-offline">
            {problems.map((p) => (p.kind === "line" ? t("panel.tools.motd.errLine", { n: p.line, over: p.over }) : t("panel.tools.motd.errName", { over: p.over }))).join(" ")}
          </p>
        )}
        <button
          className="btn-primary"
          disabled={pending || problems.length > 0 || !dirty}
          onClick={async () => {
            const r = await run(() => saveMotd(serverId, lines[0], lines[1]));
            if (r.ok) setSaved(lines);
          }}
        >
          <Save className="h-4 w-4" /> {t("panel.tools.motd.save")}
        </button>
      </PanelCard>
    </div>
  );
}
