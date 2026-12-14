import { Fragment, type ReactNode } from "react";
import { CopyButton } from "@/components/ui/primitives";

/** Tiny safe formatter for admin-written text: **bold**, `code`, [links](https://…) and line breaks. No raw HTML. */
function inline(text: string, keyBase: string, copyable = false): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((https?:\/\/[^)\s]+)\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyBase}-${i++}`;
    if (tok.startsWith("**")) out.push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("`"))
      out.push(copyable ? <CopyButton key={key} value={tok.slice(1, -1)} /> : <code key={key} className="rounded bg-white/10 px-1 font-mono text-[0.9em]">{tok.slice(1, -1)}</code>);
    else {
      const label = tok.slice(1, tok.indexOf("]"));
      out.push(
        <a key={key} href={m[2]} target="_blank" rel="noreferrer" className="text-brand underline">
          {label}
        </a>,
      );
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** `copyable` turns `code` spans (IBAN, Fawran number…) into one-click copy buttons. */
export function SimpleMarkdown({ text, className, copyable }: { text: string; className?: string; copyable?: boolean }) {
  const lines = text.split(/\r?\n/);
  return (
    <div className={`prose-panel space-y-1 text-sm leading-relaxed ${className ?? ""}`}>
      {lines.map((line, i) =>
        line.trim() === "" ? (
          <div key={i} className="h-2" />
        ) : /^\s*[-*]\s+/.test(line) ? (
          <div key={i} className="flex gap-2">
            <span className="text-brand">•</span>
            <span>{inline(line.replace(/^\s*[-*]\s+/, ""), String(i), copyable)}</span>
          </div>
        ) : (
          <p key={i}>
            <Fragment>{inline(line, String(i), copyable)}</Fragment>
          </p>
        ),
      )}
    </div>
  );
}
