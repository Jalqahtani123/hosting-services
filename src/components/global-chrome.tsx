"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { BookOpen, Clock, CornerDownLeft, FileText, Network, Search, Server, Ticket, User, X } from "lucide-react";
import { commandSearch } from "@/actions/search";
import { flattenGroups, groupItems, pushRecent, type PaletteItem, type PaletteKind } from "@/lib/command-search";
import { HighlightText } from "@/components/ui/highlight-text";
import { paletteKeyAction, stepIndex } from "@/lib/palette-keys";
import { pluralKey } from "@/lib/plural";
import { SHORTCUT_ROWS, isTypingTarget, stepSequence, type SequenceState } from "@/lib/shortcuts";
import { Modal, useFocusTrap } from "@/components/ui/primitives";
import { useRestorePaletteFocus } from "@/components/ui/restore-focus";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";

const KIND_ICON: Record<PaletteKind, typeof Search> = { page: FileText, server: Server, ticket: Ticket, mode: Network, user: User };
/** Shortcut-sheet row label -> dictionary key. */
const SHORTCUT_KEY: Record<string, string> = {
  "Open the command palette": "sc.palette",
  "Show this cheat-sheet": "sc.sheet",
  "Go to Dashboard": "sc.dash",
  "Go to Wallet": "sc.wallet",
  "Go to Support": "sc.support",
  "Go to Admin panel": "sc.admin",
  "Close dialogs and menus": "sc.esc",
  "Console: previous / next command": "sc.conPrev",
  "Console: autocomplete player names": "sc.conTab",
  "Console: send the command": "sc.conSend",
};
const RECENT_KEY = "cmdk:recent:v1";
export const OPEN_PALETTE_EVENT = "open-command-palette";

function loadRecent(): PaletteItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x) => x && typeof x.id === "string" && typeof x.href === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}

/** Global command palette (Ctrl/Cmd+K), `?` shortcut cheat-sheet and `g x` navigation sequences. Mounted once per app shell. */
export function GlobalChrome({ canAdmin, palette = true }: { canAdmin: boolean; palette?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const seq = useRef<SequenceState>({ pending: false, at: 0 });
  // Inside a server panel the panel's own (tool) palette owns Ctrl+K; never double-open.
  const insideServer = pathname.startsWith("/dashboard/servers/");
  const paletteOn = palette && !insideServer;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        if (!paletteOn) return;
        e.preventDefault();
        setOpen((v) => !v);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target as HTMLElement | null)) return;
      if (e.key === "?") {
        e.preventDefault();
        setSheet((v) => !v);
        return;
      }
      if (e.key.length !== 1) return;
      const res = stepSequence(seq.current, e.key, Date.now(), canAdmin);
      seq.current = res.state;
      if (res.href) {
        e.preventDefault();
        router.push(res.href);
      }
    };
    const onOpen = () => paletteOn && setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_PALETTE_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_PALETTE_EVENT, onOpen);
    };
  }, [paletteOn, canAdmin, router]);

  return (
    <>
      {paletteOn && open && <PaletteDialog onClose={() => setOpen(false)} />}
      <ShortcutSheet open={sheet} onClose={() => setSheet(false)} canAdmin={canAdmin} />
    </>
  );
}

function PaletteDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { t, lang } = useT();
  const [q, setQ] = useState("");
  const [items, setItems] = useState<PaletteItem[]>([]);
  const [recent, setRecent] = useState<PaletteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const seqNo = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(true, box, onClose);
  useRestorePaletteFocus(true);

  useEffect(() => {
    setRecent(loadRecent());
    requestAnimationFrame(() => input.current?.focus());
  }, []);

  useEffect(() => {
    const n = ++seqNo.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await commandSearch(q);
        if (n === seqNo.current) setItems(res);
      } catch {
        if (n === seqNo.current) setItems([]);
      } finally {
        if (n === seqNo.current) setLoading(false);
      }
    }, q ? 160 : 0);
    return () => clearTimeout(t);
  }, [q]);

  const groups = useMemo(() => {
    const g = groupItems(items);
    if (!q.trim() && recent.length) return [{ kind: "recent" as const, label: t("palette.recent"), items: recent }, ...g];
    return g;
  }, [items, recent, q, t]);
  const flat = useMemo(() => flattenGroups(groups), [groups]);
  useEffect(() => setI(0), [q, flat.length]);

  const go = useCallback(
    (item: PaletteItem) => {
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(pushRecent(loadRecent(), item)));
      } catch {
        /* private mode */
      }
      onClose();
      router.push(item.href);
    },
    [onClose, router],
  );

  const idx = flat.length ? Math.min(i, flat.length - 1) : -1;
  useEffect(() => {
    if (idx >= 0) document.getElementById(`cmdk-opt-${idx}`)?.scrollIntoView({ block: "nearest" });
  }, [idx]);
  const searching = Boolean(q.trim());

  let n = -1;
  return (
    <div data-testid="command-palette" className="fixed inset-0 z-[70] flex items-start justify-center bg-bg-canvas/55 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-4 sm:pt-[10dvh]" onMouseDown={onClose}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={t("palette.title")} className="modal-in lg-sheet flex max-h-full w-full max-w-xl flex-col glass-elevated overflow-hidden" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-border-subtle px-4">
          <Search className="h-4 w-4 shrink-0 text-text-muted" aria-hidden />
          <input
            ref={input}
            data-testid="command-input"
            role="combobox"
            aria-expanded={flat.length > 0}
            aria-controls="cmdk-list"
            aria-autocomplete="list"
            aria-activedescendant={idx >= 0 ? `cmdk-opt-${idx}` : undefined}
            className="min-h-11 w-full bg-transparent py-3 text-sm text-text-primary outline-none placeholder:text-text-muted"
            placeholder={t("palette.placeholder")}
            value={q}
            maxLength={80}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setQ(e.target.value)}
            aria-label={t("palette.search")}
            onKeyDown={(e) => {
              const action = paletteKeyAction({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, isComposing: e.nativeEvent.isComposing, repeat: e.repeat, keyCode: e.keyCode }, searching);
              if (!action) return;
              if (action === "select") {
                if (flat[idx]) {
                  e.preventDefault();
                  go(flat[idx]);
                }
                return;
              }
              if (!flat.length) return;
              e.preventDefault();
              setI(stepIndex(action, idx, flat.length));
            }}
          />
          <kbd className="rounded border border-border-subtle px-1.5 text-[10px] text-text-secondary max-sm:hidden">ESC</kbd>
          <button type="button" onClick={onClose} aria-label={t("ui.close")} className="-me-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-elevated hover:text-text-primary sm:hidden">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <p className="sr-only" role="status" aria-live="polite">{!loading && searching ? t(pluralKey(lang, "palette.count", flat.length), { n: flat.length }) : ""}</p>
        {!flat.length && <p className="px-3 py-8 text-center text-sm text-text-muted">{loading ? t("palette.searching") : q ? t("palette.none", { q }) : t("palette.start")}</p>}
        <div id="cmdk-list" role="listbox" aria-label={t("palette.results")} className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 scrollbar-thin sm:max-h-[60dvh]", !flat.length && "hidden")}>
          {groups.map((g) => (
            <div key={g.kind} role="group" aria-labelledby={`cmdk-group-${g.kind}`} className="mb-1">
              <div id={`cmdk-group-${g.kind}`} className="flex items-center gap-1.5 px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wider text-text-secondary">
                {g.kind === "recent" && <Clock className="h-3 w-3" aria-hidden />} {g.kind === "recent" ? g.label : t(`palette.kind.${g.kind}`)}
              </div>
              {g.items.map((item) => {
                n += 1;
                const k = n;
                const Icon = KIND_ICON[item.kind] ?? BookOpen;
                return (
                  <div
                    key={`${g.kind}:${item.id}`}
                    id={`cmdk-opt-${k}`}
                    role="option"
                    data-testid="command-result"
                    aria-selected={k === idx}
                    onMouseMove={() => k !== idx && setI(k)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => go(item)}
                    className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-start text-sm", k === idx ? "bg-text-primary/[0.09] text-text-primary" : "text-text-secondary")}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-text-muted" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate"><HighlightText text={item.label} query={q} /></span>
                      {item.sub && <span className="block truncate text-xs text-text-muted">{item.sub}</span>}
                    </span>
                    {k === idx && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-text-muted rtl:-scale-x-100" aria-hidden />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3 border-t border-border-subtle px-4 py-2 text-[11px] text-text-muted max-sm:hidden">
          <span>{t("palette.nav")}</span>
          <span>{t("palette.open")}</span>
          <span>{t("palette.close")}</span>
          <span className="ms-auto">{t("palette.all")}</span>
        </div>
      </div>
    </div>
  );
}

function ShortcutSheet({ open, onClose, canAdmin }: { open: boolean; onClose: () => void; canAdmin: boolean }) {
  const { t } = useT();
  const rows = SHORTCUT_ROWS.filter((r) => !r.adminOnly || canAdmin);
  return (
    <Modal open={open} onClose={onClose} title={t("sc.title")}>
      <div data-testid="shortcut-sheet" className="space-y-5">
        {(["Global", "Console"] as const).map((group) => (
          <div key={group}>
            <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-text-secondary">{t(group === "Global" ? "sc.global" : "sc.console")}</div>
            <ul className="space-y-1.5">
              {rows.filter((r) => r.group === group).map((r) => (
                <li key={r.label} className="flex items-center justify-between gap-3 text-sm text-text-secondary">
                  <span>{SHORTCUT_KEY[r.label] ? t(SHORTCUT_KEY[r.label]) : r.label}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {r.keys.map((k, idx) => (
                      <kbd key={idx} dir="ltr" className="rounded border border-text-primary/15 bg-text-primary/5 px-1.5 py-0.5 font-mono text-xs text-text-primary">{k}</kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Modal>
  );
}

/** Small header button that opens the palette on touch devices / for mouse users. */
export function PaletteButton() {
  const { t } = useT();
  return (
    <button type="button" data-palette-trigger className="btn-ghost btn-sm max-sm:h-11 max-sm:w-11 max-sm:p-0!" onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT))} aria-label={t("palette.btnAria")}>
      <Search className="h-4 w-4 sm:h-3.5 sm:w-3.5" /> <span className="hidden sm:inline">{t("palette.search")}</span>
      <kbd className="hidden rounded border border-border-subtle px-1 text-[10px] text-text-secondary md:inline">Ctrl K</kbd>
    </button>
  );
}
