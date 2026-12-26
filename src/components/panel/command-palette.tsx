"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Play, RotateCw, Search, Server, Square, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFocusTrap } from "@/components/ui/primitives";
import { PALETTE_TRIGGER_SELECTOR, useRestorePaletteFocus } from "@/components/ui/restore-focus";
import { HighlightText } from "@/components/ui/highlight-text";
import { useAction } from "@/components/ui/use-action";
import { serverPower } from "@/actions/server";
import { TOOLS, toolLabel, type ToolDef, type ToolId } from "./tools";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";
import { paletteKeyAction, stepIndex } from "@/lib/palette-keys";
import { pluralKey } from "@/lib/plural";
import { TOOL_ICONS } from "./icons";
import {
  PANEL_RECENT_KEY,
  PANEL_STATUSES,
  buildSections,
  limitServers,
  needsConfirm,
  parseToolRecents,
  powerEntries,
  pushToolRecent,
  serverEntries,
  stepConfirm,
  toolEntries,
  type PaletteAction,
  type PaletteEntry,
} from "./palette-model";

const POWER_ICON = { start: Play, stop: Square, restart: RotateCw } as const;
const LIST_ID = "panel-palette-list";
const optId = (i: number) => `panel-palette-opt-${i}`;

type Props = {
  open: boolean;
  onClose: () => void;
  onPick: (id: ToolId) => void;
  locks: Record<ToolId, string | null>;
  tools?: ToolDef[];
  serverId: string;
  status: string;
  /** Viewer holds the power permission and the panel is not locked (suspended / overdue). */
  canPower: boolean;
  servers: { id: string; name: string; status: string }[];
};

export function CommandPalette({ open, onClose, onPick, locks, tools = TOOLS, serverId, status, canPower, servers }: Props) {
  const { t, lang } = useT();
  const router = useRouter();
  const { run } = useAction();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [recents, setRecents] = useState<ToolId[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);

  const entries = useMemo(() => {
    const labels = { tool: (d: ToolDef) => toolLabel(t, d), power: (a: PaletteAction) => t(`panel.palette.action.${a}`) };
    return [...toolEntries(tools, labels), ...powerEntries(status, canPower, labels), ...limitServers(serverEntries(servers, serverId, (s) => (PANEL_STATUSES.includes(s) ? t(`panel.status.${s}`) : s)), q)];
  }, [tools, status, canPower, servers, serverId, t, q]);
  const recentEntries = useMemo(
    () => recents.flatMap((id) => entries.flatMap((e): PaletteEntry[] => (e.type === "tool" && e.id === id ? [{ ...e, group: "recent", key: `recent:${id}` }] : []))),
    [recents, entries],
  );
  const sections = useMemo(() => buildSections(entries, q, recentEntries), [entries, q, recentEntries]);
  const flat = useMemo(() => sections.flatMap((s) => s.entries), [sections]);
  const idx = flat.length ? Math.min(active, flat.length - 1) : -1;

  useEffect(() => {
    if (!open) return;
    setQ("");
    setActive(0);
    setPending(null);
    setNote("");
    try {
      setRecents(parseToolRecents(localStorage.getItem(PANEL_RECENT_KEY), tools.map((d) => d.id)));
    } catch {
      setRecents([]);
    }
    requestAnimationFrame(() => input.current?.focus());
  }, [open, tools]);
  useEffect(() => {
    if (open && idx >= 0) document.getElementById(optId(idx))?.scrollIntoView({ block: "nearest" });
  }, [open, idx]);
  useFocusTrap(open, box, onClose);
  useRestorePaletteFocus(open, [PALETTE_TRIGGER_SELECTOR, 'button[aria-label="Open server menu"]']);

  const moveTo = useCallback((i: number) => {
    setActive(i);
    setPending(null);
    setNote("");
  }, []);

  const activate = (entry: PaletteEntry) => {
    if (entry.type === "tool") {
      const lock = locks[entry.id];
      if (lock) {
        setNote(t("panel.palette.locked", { tool: entry.label, reason: localizeMessage(lang, lock) }));
        return;
      }
      try {
        localStorage.setItem(PANEL_RECENT_KEY, JSON.stringify(pushToolRecent(parseToolRecents(localStorage.getItem(PANEL_RECENT_KEY), tools.map((d) => d.id)), entry.id)));
      } catch {
        /* private mode */
      }
      onPick(entry.id);
      onClose();
    } else if (entry.type === "power") {
      const step = stepConfirm(pending, { key: entry.key, id: entry.id });
      setPending(step.pending);
      if (!step.run) {
        setNote(`${t("panel.palette.confirm")}: ${entry.label}. ${t("panel.palette.confirmHint")}`);
        return;
      }
      onClose();
      void run(() => serverPower(serverId, entry.id));
    } else {
      onClose();
      router.push(`/dashboard/servers/${entry.id}`);
    }
  };

  if (!open) return null;
  const searching = Boolean(q.trim());
  const countText = t(pluralKey(lang, "panel.palette.count", flat.length), { n: flat.length });
  let n = -1;
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-bg-canvas/80 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-4 sm:pt-[12dvh]" onMouseDown={onClose}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={t("panel.palette.title")} className="modal-in lg-sheet flex max-h-full w-full max-w-lg flex-col overflow-hidden glass-elevated" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-border-subtle px-4">
          <Search className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden />
          <input
            ref={input}
            role="combobox"
            aria-expanded={flat.length > 0}
            aria-controls={LIST_ID}
            aria-autocomplete="list"
            aria-activedescendant={idx >= 0 ? optId(idx) : undefined}
            aria-label={t("panel.palette.search")}
            className="min-h-11 w-full bg-transparent py-3 text-sm text-text-primary outline-none placeholder:text-text-secondary"
            placeholder={t("panel.palette.placeholder")}
            value={q}
            maxLength={80}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => {
              setQ(e.target.value);
              moveTo(0);
            }}
            onKeyDown={(e) => {
              const action = paletteKeyAction({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, isComposing: e.nativeEvent.isComposing, repeat: e.repeat, keyCode: e.keyCode }, searching);
              if (!action) return;
              if (action === "select") {
                if (flat[idx]) {
                  e.preventDefault();
                  activate(flat[idx]);
                }
                return;
              }
              if (!flat.length) return;
              e.preventDefault();
              moveTo(stepIndex(action, idx, flat.length));
            }}
          />
          <kbd dir="ltr" className="rounded border border-border-subtle px-1.5 text-[10px] text-text-secondary max-sm:hidden">ESC</kbd>
          <button type="button" onClick={onClose} aria-label={t("ui.close")} className="-me-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-elevated hover:text-text-primary sm:hidden">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <p className="sr-only" role="status" aria-live="polite">{note || (searching ? countText : "")}</p>
        {!flat.length && <p className="px-3 py-6 text-center text-sm text-text-secondary">{t("panel.palette.none", { q })}</p>}
        <div id={LIST_ID} role="listbox" aria-label={t("panel.palette.results")} className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 scrollbar-thin sm:max-h-80", !flat.length && "hidden")}>
          {sections.map((s) => (
            <div key={s.group} role="group" aria-labelledby={`panel-palette-group-${s.group}`} className="mb-1">
              <div id={`panel-palette-group-${s.group}`} className="px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wider text-text-secondary">{t(`panel.palette.group.${s.group}`)}</div>
              {s.entries.map((e) => {
                n += 1;
                const i = n;
                const selected = i === idx;
                const lock = e.type === "tool" ? locks[e.id] : null;
                const confirming = e.type === "power" && pending === e.key && needsConfirm(e.id);
                const Icon = e.type === "tool" ? TOOL_ICONS[tools.find((d) => d.id === e.id)?.icon ?? "Terminal"] : e.type === "power" ? POWER_ICON[e.id] : Server;
                const sub = lock ? localizeMessage(lang, lock) : confirming ? t("panel.palette.confirmHint") : e.sub;
                return (
                  <div
                    key={e.key}
                    id={optId(i)}
                    role="option"
                    aria-selected={selected}
                    aria-disabled={lock ? true : undefined}
                    data-testid={`panel-palette-option-${e.key}`}
                    onMouseMove={() => i !== idx && moveTo(i)}
                    onMouseDown={(ev) => ev.preventDefault()}
                    onClick={() => activate(e)}
                    className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-start text-sm", selected ? "bg-bg-elevated text-text-primary" : "text-text-secondary", lock && "opacity-60", confirming && "ring-1 ring-accent-primary/50")}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-accent-fg" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate"><HighlightText text={e.label} query={q} /></span>
                      {sub && <span className="block text-xs text-text-secondary">{sub}</span>}
                    </span>
                    {lock ? (
                      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    ) : confirming ? (
                      <span className="shrink-0 rounded-md bg-accent-muted px-2 py-0.5 text-xs font-semibold text-accent-fg">{t("panel.palette.confirm")}</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-4 border-t border-border-subtle px-4 py-2 text-[11px] text-text-secondary max-sm:hidden" data-testid="panel-palette-hints">
          <span>{t("panel.palette.hint.nav")}</span>
          <span>{t("panel.palette.hint.select")}</span>
          <span>{t("panel.palette.hint.close")}</span>
        </div>
      </div>
    </div>
  );
}
