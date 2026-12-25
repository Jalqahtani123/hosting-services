"use client";

import { useMemo, useRef, type KeyboardEventHandler } from "react";
import { TOKEN_CLASS, detectLang, tokenize } from "@/lib/highlight";
import { cn } from "@/lib/utils";

const MAX_HIGHLIGHT = 200_000;
const SHARED = "font-mono text-xs leading-relaxed p-3 whitespace-pre [tab-size:2]";

/**
 * Plain <textarea> with a syntax-highlighted <pre> layered behind it (transparent text, visible caret).
 * Editing behaviour is the native textarea's; highlighting is skipped for unknown file types and very large files.
 */
export function CodeEditor({ value, onChange, filename, onKeyDown, className }: { value: string; onChange: (v: string) => void; filename: string; onKeyDown?: KeyboardEventHandler<HTMLTextAreaElement>; className?: string }) {
  const lang = detectLang(filename);
  const pre = useRef<HTMLPreElement>(null);
  const enabled = !!lang && value.length <= MAX_HIGHLIGHT;
  const tokens = useMemo(() => (enabled && lang ? tokenize(value, lang) : []), [enabled, lang, value]);
  return (
    <div dir="ltr" data-testid="code-editor" data-highlight={enabled ? lang : "off"} className={cn("relative h-[60vh] overflow-hidden rounded-xl border border-border-subtle bg-bg-canvas", className)}>
      {enabled && (
        <pre ref={pre} aria-hidden className={cn(SHARED, "pointer-events-none absolute left-0 top-0 m-0 min-h-full min-w-full")}>
          {tokens.map((t, i) => (
            <span key={i} className={TOKEN_CLASS[t.type]}>{t.text}</span>
          ))}
          {"\n"}
        </pre>
      )}
      <textarea
        className={cn(SHARED, "absolute inset-0 h-full w-full resize-none overflow-auto border-0 bg-transparent outline-none selection:bg-accent-primary/30", enabled ? "text-transparent caret-text-primary" : "text-text-primary")}
        spellCheck={false}
        wrap="off"
        value={value}
        aria-label={`Edit ${filename}`}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onScroll={(e) => {
          if (pre.current) pre.current.style.transform = `translate(${-e.currentTarget.scrollLeft}px, ${-e.currentTarget.scrollTop}px)`;
        }}
      />
    </div>
  );
}
