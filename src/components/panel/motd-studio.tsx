"use client";

import { useEffect, useRef, useState } from "react";
import { Palette, Save, Wand2 } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { readMotd, saveMotd } from "@/actions/tools";
import { COLOR_CODES, FORMAT_CODES, fromPropertiesMotd, gradientText, insertCode, parseMotd, stripMotd } from "@/lib/motd";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import { PanelCard, ToolHeader } from "./tool-header";
import { useImageOk } from "./use-image-ok";

function MotdLine({ text }: { text: string }) {
  return (
    <div className="h-5 whitespace-pre font-mono text-[15px] leading-5">
      {parseMotd(text).map((s, i) => (
        <span
          key={i}
          style={{ color: s.color }}
          className={cn(s.bold && "font-semibold", s.italic && "italic", s.underline && "underline", s.strike && "line-through", s.obfuscated && "blur-[1.5px]")}
        >
          {s.text}
        </span>
      ))}
    </div>
  );
}

export function MotdStudioTool({ serverId, serverName, iconUrl, players, maxPlayers }: { serverId: string; serverName: string; iconUrl: string; players: number; maxPlayers: number }) {
  const { t } = useT();
  const { run, pending } = useAction();
  const [lines, setLines] = useState<[string, string]>(["&aWelcome to &l" + serverName, "&7Survival &8• &ePvP &8• &bEvents"]);
  const [active, setActive] = useState<0 | 1>(0);
  const [grad, setGrad] = useState({ text: serverName, from: "#55FFFF", to: "#FF55FF", bold: true });
  const icon = useImageOk(iconUrl);
  const refs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];

  useEffect(() => {
    void readMotd(serverId).then((r) => r.ok && r.data && setLines(fromPropertiesMotd(r.data)));
  }, [serverId]);

  /** Last known selection per line; null until the user has put a cursor in that line. */
  const sel = useRef<[{ start: number; end: number } | null, { start: number; end: number } | null]>([null, null]);
  const remember = (i: 0 | 1) => {
    const el = refs[i].current;
    if (el && el.selectionStart !== null) sel.current[i] = { start: el.selectionStart, end: el.selectionEnd ?? el.selectionStart };
  };

  function insert(code: string) {
    const el = refs[active].current;
    const at = sel.current[active];
    const r = insertCode(lines[active], code, at?.start ?? null, at?.end ?? null);
    setLines((l) => (active === 0 ? [r.value, l[1]] : [l[0], r.value]));
    sel.current[active] = { start: r.caret, end: r.caret };
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(r.caret, r.caret);
    });
  }

  return (
    <div className="space-y-5">
      <ToolHeader icon={<Palette className="h-5 w-5" />} title={t("panel.tool.motd")}>
        {t("panel.tools.motd.sub")}
      </ToolHeader>
      <PanelCard className="space-y-4">
        <div>
          <span className="label">{t("panel.tools.motd.preview")}</span>
          <div dir="ltr" className="flex items-center gap-3 rounded-lg border-2 border-[#2b2b2b] bg-[#1d1d1d] p-2 shadow-inner">
            {icon.ok ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img ref={icon.ref} src={iconUrl} alt="" className="h-16 w-16 [image-rendering:pixelated]" onError={icon.onError} />
            ) : (
              <span className="flex h-16 w-16 items-center justify-center bg-[#3a3a3a] font-mono text-2xl text-text-primary">{serverName.charAt(0)}</span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex justify-between font-mono text-[15px] text-text-primary">
                <span className="truncate">{serverName}</span>
                <span className="text-[#AAAAAA]">
                  {players}<span className="text-[#555]">/</span>{maxPlayers || 20}
                  <span className="ms-2 inline-flex items-end gap-[2px] align-middle">
                    {[3, 5, 7, 9, 11].map((h) => <span key={h} className="w-[3px] bg-[#55FF55]" style={{ height: h }} />)}
                  </span>
                </span>
              </div>
              <MotdLine text={lines[0]} />
              <MotdLine text={lines[1]} />
            </div>
          </div>
        </div>
        {([0, 1] as const).map((i) => (
          <label key={i} className="block">
            <span className="label flex justify-between">
              {t("panel.tools.motd.line", { n: i + 1 })}
              <span className={cn("normal-case tracking-normal", stripMotd(lines[i]).length > 45 ? "text-status-pending" : "text-text-secondary")}>{t("panel.tools.motd.chars", { n: stripMotd(lines[i]).length })}</span>
            </span>
            <input
              ref={refs[i]}
              dir="ltr" className={cn("input text-start font-mono", active === i && "border-accent-primary/60")}
              value={lines[i]}
              onFocus={() => setActive(i)}
              onSelect={() => remember(i)}
              onKeyUp={() => remember(i)}
              onBlur={() => remember(i)}
              onChange={(e) => setLines((l) => (i === 0 ? [e.target.value, l[1]] : [l[0], e.target.value]))}
            />
          </label>
        ))}
        <div>
          <span className="label">{t("panel.tools.motd.colorsInto", { n: active + 1 })}</span>
          <div className="flex flex-wrap gap-1.5">
            {COLOR_CODES.map((c) => (
              <button key={c.code} title={`${t(`panel.tools.motd.color.${c.code}`)} (&${c.code})`} aria-label={`${t(`panel.tools.motd.color.${c.code}`)} (&${c.code})`} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(`&${c.code}`)} className="h-11 w-11 rounded-md border border-border-strong sm:h-7 sm:w-7" style={{ background: c.hex }} />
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
        <div className="rounded-xl border border-border-subtle p-3">
          <span className="label flex items-center gap-1"><Wand2 className="h-3.5 w-3.5" /> {t("panel.tools.motd.gradient")}</span>
          <div className="flex flex-wrap items-center gap-2">
            <input className="input max-w-56" value={grad.text} onChange={(e) => setGrad({ ...grad, text: e.target.value })} aria-label={t("panel.tools.motd.gradText")} />
            <input type="color" value={grad.from} onChange={(e) => setGrad({ ...grad, from: e.target.value })} className="h-9 w-10 rounded bg-transparent" aria-label={t("panel.tools.motd.from")} />
            <input type="color" value={grad.to} onChange={(e) => setGrad({ ...grad, to: e.target.value })} className="h-9 w-10 rounded bg-transparent" aria-label={t("panel.tools.motd.to")} />
            <label className="flex items-center gap-1 text-xs text-text-secondary"><input type="checkbox" checked={grad.bold} onChange={(e) => setGrad({ ...grad, bold: e.target.checked })} /> {t("panel.tools.motd.bold")}</label>
            <button className="btn-ghost btn-sm" onClick={() => setLines((l) => (active === 0 ? [gradientText(grad.text, grad.from, grad.to, grad.bold), l[1]] : [l[0], gradientText(grad.text, grad.from, grad.to, grad.bold)]))}>
              {t("panel.tools.motd.useOn", { n: active + 1 })}
            </button>
          </div>
          <p className="mt-1 text-xs text-text-secondary">{t("panel.tools.motd.gradNote")}</p>
        </div>
        <button className="btn-primary" disabled={pending} onClick={() => run(() => saveMotd(serverId, lines[0], lines[1]))}>
          <Save className="h-4 w-4" /> {t("panel.tools.motd.save")}
        </button>
      </PanelCard>
    </div>
  );
}
