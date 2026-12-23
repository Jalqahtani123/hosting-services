"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { File as FileIcon, Folder, Search, Terminal, RefreshCw, LayoutGrid } from "lucide-react";
import { cn } from "@/lib/utils";
import { Modal } from "@/components/ui/primitives";
import { searchItems, type SearchItem, type SearchKind } from "@/lib/demo-search";
import { useDemo } from "./demo-context";

const KIND_ICON: Record<SearchKind, typeof Folder> = { tab: LayoutGrid, action: RefreshCw, folder: Folder, file: FileIcon };

function SearchPanel({ items, onSelect }: { items: readonly SearchItem[]; onSelect: (item: SearchItem) => void }) {
  const { tr } = useDemo();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const results = useMemo(() => searchItems(items, q), [items, q]);
  const idx = results.length ? Math.min(active, results.length - 1) : -1;
  const optId = (i: number) => `demo-search-opt-${i}`;
  /* No `autoFocus` on the input: it runs at commit, before the Modal's focus trap records the opener, so Escape would drop focus on <body>. The trap focuses the first input itself. */

  useEffect(() => {
    if (idx >= 0) document.getElementById(optId(idx))?.scrollIntoView({ block: "nearest" });
  }, [idx]);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || !results.length) return;
    if (e.key === "ArrowDown") setActive((idx + 1) % results.length);
    else if (e.key === "ArrowUp") setActive((idx - 1 + results.length) % results.length);
    else if ((e.ctrlKey || e.metaKey) && e.key === "Home") setActive(0); // plain Home / End keep moving the text caret
    else if ((e.ctrlKey || e.metaKey) && e.key === "End") setActive(results.length - 1);
    else if (e.key === "Enter") onSelect(results[idx]);
    else return;
    e.preventDefault();
  };

  return (
    <div data-testid="demo-search" className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" aria-hidden />
        <input
          type="text"
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={results.length > 0 ? "demo-search-list" : undefined}
          aria-autocomplete="list"
          aria-activedescendant={idx >= 0 ? optId(idx) : undefined}
          aria-label={tr("demo.search.label")}
          className="input min-h-11 w-full ps-9 text-start"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={tr("demo.search.placeholder")}
          maxLength={80}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          data-testid="demo-search-input"
        />
      </div>
      <p className="sr-only" role="status" aria-live="polite">{q.trim() ? tr("demo.search.count", { n: results.length }) : ""}</p>
      {results.length === 0 ? (
        <p className="px-1 py-4 text-sm text-text-secondary" data-testid="demo-search-empty">{tr("demo.search.none", { q: q.trim() })}</p>
      ) : (
        <ul id="demo-search-list" role="listbox" aria-label={tr("demo.search.results")} className="max-h-[50dvh] overflow-y-auto scrollbar-thin">
          {results.map((r, i) => {
            const Icon = r.target.type === "action" && r.target.action === "doctor" ? Terminal : KIND_ICON[r.kind];
            return (
              <li
                key={r.id}
                id={optId(i)}
                role="option"
                aria-selected={i === idx}
                data-testid={`demo-search-result-${r.id}`}
                onMouseMove={() => i !== idx && setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onSelect(r)}
                className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-text-secondary", i === idx && "bg-bg-elevated text-text-primary")}
              >
                <Icon className={cn("h-4 w-4 shrink-0", r.kind === "folder" ? "text-accent-primary" : "text-text-secondary")} aria-hidden />
                <span className="min-w-0 flex-1 truncate" dir={r.kind === "file" || r.kind === "folder" ? "ltr" : undefined}>
                  {r.label}
                  {r.hint && <span className="ms-2 text-xs text-text-secondary" dir="ltr">{r.hint}</span>}
                </span>
                <span className="shrink-0 rounded border border-border-subtle bg-bg-inset px-1.5 text-[10px] text-text-secondary">{tr(`demo.search.kind.${r.kind}`)}</span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="hidden text-xs text-text-secondary sm:block">{tr("demo.search.hint")}</p>
    </div>
  );
}

/**
 * Twin of the real panel's Ctrl+K palette, running on in-memory data only. The keyboard shortcut is registered once for the page and
 * removed on unmount; it leaves other open dialogs alone (the file editor, the menu drawer) and only takes over the browser's own Ctrl+K here.
 */
export function DemoSearch({ open, onOpen, onClose, items, onSelect }: { open: boolean; onOpen: () => void; onClose: () => void; items: readonly SearchItem[]; onSelect: (item: SearchItem) => void }) {
  const { tr, lang } = useDemo();
  const openRef = useRef(open);
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    openRef.current = open;
    onOpenRef.current = onOpen;
  });
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (openRef.current) return e.preventDefault();
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      e.preventDefault();
      onOpenRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <Modal open={open} onClose={onClose} title={tr("demo.search.title")} dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} closeLabel={tr("demo.fm.close")} backdropClassName="items-start! pt-[8dvh]! sm:pt-[12dvh]!">
      <SearchPanel items={items} onSelect={onSelect} />
    </Modal>
  );
}
