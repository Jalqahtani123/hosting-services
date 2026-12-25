"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DndContext, DragOverlay, useDraggable, useDroppable, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { Eraser, History, Loader2, Search, Trash2, UserX } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { CopyButton, Drawer, EmptyState, Modal, Tabs } from "@/components/ui/primitives";
import { useDndSensors } from "@/components/dnd";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n-provider";
import { localizeMessage } from "@/lib/error-i18n";
import { clearEnderChest, clearInventory, editInventory, getInventory, restoreBackup } from "@/actions/inventory";
import {
  ARMOR_SLOTS,
  ITEM_CATALOG,
  SLOT_OFFHAND,
  applyOpToDto,
  isValidItemId,
  itemDisplayName,
  maxStackSize,
  normalizeItemId,
  type InvItem,
  type InvOp,
  type InventoryDto,
  type Section,
} from "@/lib/inventory-shared";
import type { PlayerInventory } from "@/lib/player-inventory";

export type EditorPlayer = { uuid: string; name: string; online: boolean };

type Tr = (key: string, vars?: Record<string, string | number>) => string;
const ARMOR_KEY: Record<number, string> = { 103: "helmet", 102: "chestplate", 101: "leggings", 100: "boots", [-106]: "offhand" };
const armorLabel = (t: Tr, slot: number) => (ARMOR_KEY[slot] ? t(`panel.tools.inv.${ARMOR_KEY[slot]}`) : undefined);
const sectionLabel = (t: Tr, s: Section) => t(`panel.tools.inv.section.${s === "ender" ? "ender" : "inventory"}`);

function hueOf(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
  return h;
}
function initialsOf(id: string) {
  const parts = (id.split(":")[1] ?? id).split("_").filter(Boolean);
  const s = parts.length > 1 ? parts.slice(0, 3).map((p) => p[0]).join("") : (parts[0] ?? "?").slice(0, 3);
  return s.toUpperCase();
}
const nameOf = (it: InvItem) => it.displayName || itemDisplayName(it.id);
const levelRoman = (n: number) => ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"][n] ?? String(n);

function ItemTile({ item }: { item: InvItem }) {
  const hue = hueOf(item.id);
  const enchanted = item.enchantments.length > 0;
  return (
    <span
      className={cn("pointer-events-none absolute inset-[3px] flex items-center justify-center rounded-[3px] border text-[10px] font-extrabold leading-none text-text-primary sm:text-xs", enchanted ? "border-accent-primary shadow-[0_0_8px_var(--accent-primary)]" : "border-bg-canvas/40")}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 55% 48%), hsl(${(hue + 40) % 360} 55% 30%))` }}
    >
      <span className="drop-shadow-[0_1px_0_rgba(0,0,0,0.8)]">{initialsOf(item.id)}</span>
      {item.count > 1 && <span className="absolute -bottom-0.5 right-0.5 text-[11px] font-semibold tabular-nums text-text-primary drop-shadow-[1px_1px_0_#000]">{item.count}</span>}
    </span>
  );
}

type Tip = { item: InvItem; x: number; y: number };

function Slot({
  section,
  slot,
  item,
  label,
  disabled,
  onOpen,
  onClear,
  onTip,
}: {
  section: Section;
  slot: number;
  item?: InvItem;
  label?: string;
  disabled: boolean;
  onOpen: () => void;
  onClear: () => void;
  onTip: (t: Tip | null) => void;
}) {
  const { t } = useT();
  const id = `${section}:${slot}`;
  const drag = useDraggable({ id, disabled: !item || disabled });
  const drop = useDroppable({ id, disabled });
  const aria = item ? t("panel.tools.inv.slotFull", { section: sectionLabel(t, section), slot: label ?? slot, count: item.count, item: nameOf(item) }) : t("panel.tools.inv.slotEmpty", { section: sectionLabel(t, section), slot: label ?? slot });
  const showTip = (el: HTMLElement) => {
    if (!item) return onTip(null);
    const r = el.getBoundingClientRect();
    onTip({ item, x: r.left + r.width / 2, y: r.top });
  };
  return (
    <div className="group relative aspect-square">
      <button
        type="button"
        ref={(n) => {
          drag.setNodeRef(n);
          drop.setNodeRef(n);
        }}
        data-testid={`inv-slot-${section}-${slot}`}
        aria-label={aria}
        disabled={disabled && !item}
        onClick={() => !drag.isDragging && onOpen()}
        onMouseEnter={(e) => showTip(e.currentTarget)}
        onMouseLeave={() => onTip(null)}
        onFocus={(e) => showTip(e.currentTarget)}
        onBlur={() => onTip(null)}
        className={cn(
          "absolute inset-0 touch-none rounded-[4px] border border-border-strong bg-bg-elevated shadow-inner outline-none transition focus-visible:ring-2 focus-visible:ring-accent-fg",
          drop.isOver && "bg-accent-primary/30 ring-2 ring-accent-primary",
          drag.isDragging && "opacity-40",
          !item && !disabled && "hover:bg-bg-elevated",
        )}
        {...drag.attributes}
        {...drag.listeners}
      >
        {item && <ItemTile item={item} />}
      </button>
      {item && !disabled && (
        <button
          type="button"
          aria-label={t("panel.tools.inv.slotRemove", { item: nameOf(item), section: sectionLabel(t, section), slot: label ?? slot })}
          data-testid={`inv-clear-${section}-${slot}`}
          onClick={onClear}
          className="absolute -right-1 -top-1 z-10 hidden rounded-full bg-status-offline p-0.5 text-text-primary shadow group-focus-within:block group-hover:block"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

function GiveItemModal({
  open,
  target,
  existing,
  onClose,
  onSubmit,
}: {
  open: boolean;
  target: { section: Section; slot: number } | null;
  existing?: InvItem;
  onClose: () => void;
  onSubmit: (id: string, count: number) => void;
}) {
  const { t } = useT();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState("");
  const [count, setCount] = useState(1);
  useEffect(() => {
    if (open) {
      setQuery("");
      setPicked(existing?.id ?? "");
      setCount(existing?.count ?? 1);
    }
  }, [open, existing]);
  const q = query.trim().toLowerCase();
  const results = useMemo(() => ITEM_CATALOG.filter((i) => !q || i.id.includes(q) || i.name.toLowerCase().includes(q)).slice(0, 60), [q]);
  const customId = q && q.includes(":") && isValidItemId(q) && !ITEM_CATALOG.some((i) => i.id === q) ? normalizeItemId(q) : null;
  const max = picked ? maxStackSize(picked) : 64;
  const valid = !!picked && isValidItemId(picked) && Number.isInteger(count) && count >= 1 && count <= max;
  return (
    <Modal open={open} onClose={onClose} title={existing ? t("panel.tools.inv.editItem") : t("panel.tools.inv.giveItem")}>
      <div className="space-y-3">
        <p className="text-xs text-text-secondary">
          {target ? t("panel.tools.inv.slotLine", { section: sectionLabel(t, target.section), slot: armorLabel(t, target.slot) ?? target.slot }) : ""}
          {existing ? t("panel.tools.inv.qtyOnly") : ""}
        </p>
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-text-secondary" />
          <input data-testid="item-search" className="input ps-9" placeholder={t("panel.tools.inv.searchPh")} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t("panel.tools.inv.searchAria")} autoFocus />
        </div>
        <ul className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-border-subtle p-1 scrollbar-thin" aria-label={t("panel.tools.inv.itemsAria")}>
          {customId && (
            <li>
              <button type="button" data-testid="item-custom" onClick={() => { setPicked(customId); setCount((c) => Math.min(c, maxStackSize(customId))); }} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm hover:bg-bg-elevated", picked === customId && "bg-text-primary/[0.08]")}>
                <span className="text-xs text-text-secondary">{t("panel.tools.inv.useCustom")}</span> <span dir="ltr" className="font-mono text-accent-fg">{customId}</span>
              </button>
            </li>
          )}
          {results.map((i) => (
            <li key={i.id}>
              <button type="button" data-testid={`item-option-${i.id.replace("minecraft:", "")}`} onClick={() => { setPicked(i.id); setCount((c) => Math.min(c, maxStackSize(i.id))); }} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm hover:bg-bg-elevated", picked === i.id && "bg-text-primary/[0.08]")}>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[10px] font-extrabold text-text-primary" style={{ background: `hsl(${hueOf(i.id)} 50% 38%)` }}>{initialsOf(i.id)}</span>
                <span className="flex-1 truncate text-text-primary">{i.name}</span>
                <span dir="ltr" className="hidden truncate font-mono text-[11px] text-text-secondary sm:block">{i.id}</span>
              </button>
            </li>
          ))}
          {results.length === 0 && !customId && <li className="px-2 py-3 text-center text-sm text-text-secondary">{t("panel.tools.inv.noMatch")}</li>}
        </ul>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="label">{t("panel.tools.inv.qty", { max })}</span>
            <input data-testid="item-quantity" type="number" dir="ltr" min={1} max={max} className="input w-28 tabular-nums" value={Number.isNaN(count) ? "" : count} onChange={(e) => setCount(e.target.value === "" ? NaN : Math.floor(Number(e.target.value)))} />
          </label>
          <div className="min-w-0 flex-1 truncate text-sm text-text-secondary">{picked ? <>{t("panel.tools.inv.selected")} <span className="text-text-primary">{itemDisplayName(picked)}</span></> : t("panel.tools.inv.pick")}</div>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>{t("panel.tools.inv.cancel")}</button>
          <button type="button" data-testid="give-item" className="btn-primary" disabled={!valid} onClick={() => onSubmit(normalizeItemId(picked), count)}>
            {existing ? t("panel.tools.inv.saveItem") : t("panel.tools.inv.giveItem")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function InventoryEditor({ serverId, player, open, onClose }: { serverId: string; player: EditorPlayer | null; open: boolean; onClose: () => void }) {
  const { t } = useT();
  return (
    <Drawer open={open} onClose={onClose} title={player ? t("panel.tools.inv.title", { name: player.name }) : t("panel.tools.inv.titleBare")}>
      {player && <EditorBody key={player.uuid} serverId={serverId} player={player} />}
    </Drawer>
  );
}

function EditorBody({ serverId, player }: { serverId: string; player: EditorPlayer }) {
  const { t, lang } = useT();
  const { run } = useAction();
  const sensors = useDndSensors();
  const [data, setData] = useState<InventoryDto | null>(null);
  const [meta, setMeta] = useState({ online: player.online, hasBackup: false });
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"inventory" | "ender">("inventory");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [give, setGive] = useState<{ section: Section; slot: number } | null>(null);
  const [confirm, setConfirm] = useState<null | "inventory" | "ender" | "restore">(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [dragging, setDragging] = useState<InvItem | null>(null);

  const apply = useCallback((d: PlayerInventory) => {
    setData({ inventory: d.inventory, ender: d.ender });
    setMeta({ online: d.online, hasBackup: d.hasBackup });
  }, []);

  useEffect(() => {
    let alive = true;
    void getInventory(serverId, player.uuid).then((r) => {
      if (!alive) return;
      if (r.ok && r.data) apply(r.data);
      else setError(r.ok ? t("panel.tools.inv.loadFail") : localizeMessage(lang, r.error));
    });
    return () => {
      alive = false;
    };
  }, [serverId, player.uuid, apply, t, lang]);

  /** Optimistic update with rollback when the server refuses. */
  const perform = useCallback(
    async (op: InvOp, action?: () => ReturnType<typeof editInventory>) => {
      if (!data || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      const prev = data;
      setData(applyOpToDto(prev, op));
      try {
        const r = await run(action ?? (() => editInventory(serverId, player.uuid, op)), { refresh: false });
        if (r.ok && r.data) apply(r.data);
        else setData(prev);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [data, run, serverId, player.uuid, apply],
  );

  const bySlot = useMemo(() => {
    const m = { inventory: new Map<number, InvItem>(), ender: new Map<number, InvItem>() };
    for (const s of ["inventory", "ender"] as Section[]) for (const i of data?.[s] ?? []) m[s].set(i.slot, i);
    return m;
  }, [data]);

  function renderSlot(section: Section, slot: number, label?: string) {
    return (
      <Slot
        key={`${section}:${slot}`}
        section={section}
        slot={slot}
        label={label}
        item={bySlot[section].get(slot)}
        disabled={busy}
        onTip={setTip}
        onOpen={() => !busy && setGive({ section, slot })}
        onClear={() => void perform({ kind: "clear", section, slot })}
      />
    );
  }

  function onDragStart(e: DragStartEvent) {
    const [s, n] = String(e.active.id).split(":");
    setDragging(bySlot[s as Section]?.get(Number(n)) ?? null);
    setTip(null);
  }
  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    if (!e.over) return;
    const [fs, fn] = String(e.active.id).split(":");
    const [ts, tn] = String(e.over.id).split(":");
    if (fs === ts && fn === tn) return;
    void perform({ kind: "move", from: { section: fs as Section, slot: Number(fn) }, to: { section: ts as Section, slot: Number(tn) } });
  }

  const existing = give ? bySlot[give.section].get(give.slot) : undefined;
  const confirmText = t(confirm === "inventory" ? "panel.tools.inv.clearAll" : confirm === "ender" ? "panel.tools.inv.clearEnder" : "panel.tools.inv.restoreBody", { name: player.name });

  return (
    <div data-testid="inventory-editor" className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`https://mc-heads.net/avatar/${encodeURIComponent(player.name)}/48`} alt="" className="h-12 w-12 rounded-md bg-bg-elevated" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-base font-semibold text-text-primary">{player.name}</span>
            <span className={cn("badge", meta.online ? "bg-status-online/15 text-status-online" : "bg-text-muted/20 text-text-secondary")} data-testid="inv-online-badge">{meta.online ? t("panel.tools.inv.online") : t("panel.tools.inv.offline")}</span>
          </div>
          <div className="mt-1 max-w-full overflow-hidden"><CopyButton className="font-mono" value={player.uuid} label={player.uuid} /></div>
        </div>
        {meta.hasBackup && (
          <button type="button" className="btn-ghost btn-sm" data-testid="restore-backup" disabled={busy} onClick={() => setConfirm("restore")}>
            <History className="h-3.5 w-3.5" /> {t("panel.tools.inv.restoreBtn")}
          </button>
        )}
      </div>

      {meta.online && <p className="rounded-xl border border-status-pending/30 bg-status-pending/10 p-3 text-xs text-status-pending">{t("panel.tools.inv.onlineWarn")}</p>}

      {error ? (
        <EmptyState icon={<UserX className="h-8 w-8" />} title={error}>{t("panel.tools.inv.emptyHint")}</EmptyState>
      ) : !data ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-text-secondary"><Loader2 className="h-4 w-4 animate-spin" /> {t("panel.tools.inv.loading")}</div>
      ) : (
        <>
          <Tabs tabs={[{ id: "inventory", label: t("panel.tools.inv.tabInv") }, { id: "ender", label: t("panel.tools.inv.section.ender") }]} value={tab} onChange={setTab} />
          <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
            <div dir="ltr" className={cn("rounded-2xl border border-bg-canvas/50 bg-[#2b2b2b] p-3 shadow-inner sm:p-4", busy && "opacity-80")} aria-busy={busy}>
              {tab === "inventory" ? (
                <div className="flex flex-col gap-4 sm:flex-row">
                  <div className="flex shrink-0 flex-row gap-1.5 sm:w-14 sm:flex-col">
                    {ARMOR_SLOTS.map((s) => (
                      <div key={s} className="w-12 sm:w-full"><div className="mb-0.5 truncate text-center text-[9px] uppercase tracking-wide text-text-secondary">{armorLabel(t, s)}</div>{renderSlot("inventory", s, armorLabel(t, s))}</div>
                    ))}
                    <div className="w-12 sm:w-full"><div className="mb-0.5 truncate text-center text-[9px] uppercase tracking-wide text-text-secondary">{armorLabel(t, SLOT_OFFHAND)}</div>{renderSlot("inventory", SLOT_OFFHAND, armorLabel(t, SLOT_OFFHAND))}</div>
                  </div>
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="grid grid-cols-9 gap-1" data-testid="inv-main">{Array.from({ length: 27 }, (_, i) => renderSlot("inventory", 9 + i))}</div>
                    <div className="grid grid-cols-9 gap-1" data-testid="inv-hotbar">{Array.from({ length: 9 }, (_, i) => renderSlot("inventory", i, t("panel.tools.inv.hotbar", { n: i + 1 })))}</div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-9 gap-1" data-testid="ender-grid">{Array.from({ length: 27 }, (_, i) => renderSlot("ender", i))}</div>
              )}
            </div>
            <DragOverlay dropAnimation={null}>{dragging ? <div className="relative h-12 w-12 rounded border-2 border-border-strong bg-bg-elevated"><ItemTile item={dragging} /></div> : null}</DragOverlay>
          </DndContext>
          <div className="flex flex-wrap gap-2">
            {tab === "inventory" ? (
              <button type="button" className="btn-danger btn-sm" data-testid="clear-inventory" disabled={busy || !data.inventory.length} onClick={() => setConfirm("inventory")}><Eraser className="h-3.5 w-3.5" /> {t("panel.tools.inv.clearInvBtn")}</button>
            ) : (
              <button type="button" className="btn-danger btn-sm" data-testid="clear-ender" disabled={busy || !data.ender.length} onClick={() => setConfirm("ender")}><Eraser className="h-3.5 w-3.5" /> {t("panel.tools.inv.clearEnderBtn")}</button>
            )}
          </div>
          <p className="text-xs text-text-secondary">{t("panel.tools.inv.help")}</p>
        </>
      )}

      {tip && (
        <div role="tooltip" className="pointer-events-none fixed z-[70] max-w-[240px] -translate-x-1/2 -translate-y-full rounded-lg border border-border-strong bg-bg-elevated px-3 py-2 text-xs shadow-xl" style={{ left: Math.min(Math.max(tip.x, 130), (typeof window !== "undefined" ? window.innerWidth : 1000) - 130), top: tip.y - 6 }}>
          <div className={cn("font-semibold", tip.item.enchantments.length ? "text-text-secondary" : "text-text-primary")}>{nameOf(tip.item)}</div>
          {tip.item.displayName && <div className="text-text-secondary">{itemDisplayName(tip.item.id)}</div>}
          {tip.item.enchantments.map((e) => (
            <div key={e.id} className="text-text-secondary">{itemDisplayName(e.id)} {levelRoman(e.level)}</div>
          ))}
          <div className="mt-1 text-text-secondary">{t("panel.tools.inv.count", { n: tip.item.count })}</div>
          {tip.item.damage !== undefined && <div className="text-text-secondary">{t("panel.tools.inv.durability", { n: tip.item.damage })}</div>}
          <div className="font-mono text-[10px] text-text-secondary">{tip.item.id}</div>
        </div>
      )}

      <GiveItemModal
        open={!!give}
        target={give}
        existing={existing}
        onClose={() => setGive(null)}
        onSubmit={(id, count) => {
          const g = give;
          setGive(null);
          if (g) void perform({ kind: "set", section: g.section, slot: g.slot, id, count });
        }}
      />

      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm === "restore" ? t("panel.tools.inv.modalRestore") : confirm === "ender" ? t("panel.tools.inv.modalEnder") : t("panel.tools.inv.modalClear")}>
        <p className="text-sm text-text-secondary">{confirmText}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => setConfirm(null)}>{t("panel.tools.inv.cancel")}</button>
          <button
            type="button"
            className={confirm === "restore" ? "btn-primary" : "btn-danger"}
            data-testid="confirm-action"
            onClick={async () => {
              const c = confirm;
              setConfirm(null);
              if (c === "restore") {
                if (busyRef.current) return;
                busyRef.current = true;
                setBusy(true);
                try {
                  const r = await run(() => restoreBackup(serverId, player.uuid), { refresh: false });
                  if (r.ok && r.data) apply(r.data);
                } finally {
                  busyRef.current = false;
                  setBusy(false);
                }
              } else if (c === "inventory") await perform({ kind: "clearSection", section: "inventory" }, () => clearInventory(serverId, player.uuid));
              else if (c === "ender") await perform({ kind: "clearSection", section: "ender" }, () => clearEnderChest(serverId, player.uuid));
            }}
          >
            {confirm === "restore" ? t("panel.tools.inv.modalRestore") : t("panel.tools.inv.yesClear")}
          </button>
        </div>
      </Modal>
    </div>
  );
}
