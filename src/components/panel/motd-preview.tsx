"use client";

import { useEffect, useState } from "react";
import { motdPreviewModel, type MotdLines, type MotdSegment, type PreviewEdition } from "@/lib/motd";
import { cn } from "@/lib/utils";
import { useImageOk } from "./use-image-ok";

const GLYPHS = "!#$%&*+?@ABCDEFGHJKLMNPQRSTUVWXYZ0123456789";
const randomGlyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
const shuffle = (text: string) => Array.from(text, (c) => (c === " " ? c : randomGlyph())).join("");

/** Obfuscated (&k) text: random glyphs of the same length, redrawn about 12 times a second. A fixed mask under prefers-reduced-motion. */
function Obfuscated({ text }: { text: string }) {
  const [shown, setShown] = useState(() => Array.from(text, (c) => (c === " " ? c : "▒")).join(""));
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let id: ReturnType<typeof setInterval> | undefined;
    const apply = () => {
      clearInterval(id);
      setShown(shuffle(text));
      if (!mq.matches) id = setInterval(() => setShown(shuffle(text)), 80);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => {
      clearInterval(id);
      mq.removeEventListener("change", apply);
    };
  }, [text]);
  return <span aria-hidden>{shown}</span>;
}

function Segment({ s }: { s: MotdSegment }) {
  return (
    <span
      style={{ color: s.color, textShadow: `2px 2px 0 color-mix(in srgb, ${s.color} 25%, black)` }}
      className={cn(s.bold && "font-bold tracking-[0.06em]", s.italic && "italic", s.underline && "underline", s.strike && "line-through", s.underline && s.strike && "[text-decoration-line:underline_line-through]")}
    >
      {s.obfuscated ? <Obfuscated text={s.text} /> : s.text}
    </span>
  );
}

function Line({ segments }: { segments: MotdSegment[] }) {
  return <div className="h-[18px] whitespace-pre text-[15px] leading-[18px]">{segments.map((s, i) => <Segment key={i} s={s} />)}</div>;
}

/** The pixel-ish Minecraft look without a font file: a system monospace with tracking, no smoothing and a hard drop shadow. */
const PIXEL = "font-mono tracking-[0.03em] [-webkit-font-smoothing:none] [font-smooth:never]";

export function MotdPreview({ lines, edition, serverName, iconUrl, players, maxPlayers }: { lines: MotdLines; edition: PreviewEdition; serverName: string; iconUrl: string; players: number; maxPlayers: number }) {
  const icon = useImageOk(iconUrl);
  const model = motdPreviewModel(lines, edition);
  return (
    <div dir="ltr" className={cn("flex items-center gap-3 overflow-hidden rounded-lg border-2 border-border-strong bg-bg-inset p-2 shadow-inner", PIXEL)} data-testid="motd-preview" data-edition={edition}>
      {icon.ok ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={icon.ref} src={iconUrl} alt="" className="h-16 w-16 shrink-0 [image-rendering:pixelated]" onError={icon.onError} />
      ) : (
        <span className="flex h-16 w-16 shrink-0 items-center justify-center bg-bg-elevated text-2xl text-text-primary">{serverName.charAt(0)}</span>
      )}
      <div className="min-w-0 flex-1 overflow-hidden">
        {edition === "java" ? (
          <div className="flex justify-between gap-2 text-[15px] leading-[18px] text-text-primary">
            <span className="truncate">{serverName}</span>
            <span className="shrink-0 text-text-secondary">
              {players}/{maxPlayers || 20}
              <span className="ms-2 inline-flex items-end gap-[2px] align-middle" aria-hidden>
                {[3, 5, 7, 9, 11].map((h) => <span key={h} className="w-[3px] bg-status-online" style={{ height: h }} />)}
              </span>
            </span>
          </div>
        ) : null}
        {model.map((l) => <Line key={l.line} segments={l.segments} />)}
      </div>
    </div>
  );
}
