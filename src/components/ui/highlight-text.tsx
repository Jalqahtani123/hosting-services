import { splitHighlight } from "@/lib/search-normalize";

/** Renders `text` with the characters matching `query` in a <mark>. Only React text nodes, never markup from the text. */
export function HighlightText({ text, query }: { text: string; query: string }) {
  const parts = splitHighlight(text, query);
  if (!parts.some((p) => p.match)) return <>{text}</>;
  return (
    <>
      {parts.map((p, i) =>
        p.match ? (
          <mark key={i} className="rounded-[3px] bg-accent-muted px-px font-semibold text-accent-fg">{p.text}</mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}
