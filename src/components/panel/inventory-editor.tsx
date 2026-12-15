"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DndContext, DragOverlay, useDraggable, useDroppable, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { Eraser, History, Loader2, Search, Trash2, UserX } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { CopyButton, Drawer, EmptyState, Modal, Tabs } from "@/components/ui/primitives";
import { useDndSensors } from "@/components/dnd";
import { cn } from "@/lib/utils";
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

const ARMOR_LABEL: Record<number, string> = { 103: "Helmet", 102: "Chestplate", 101: "Leggings", 100: "Boots", [-106]: "Off-hand" };
const sectionLabel = (s: Section) => (s === "ender" ? "Ender chest" : "Inventory");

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
      className={cn("pointer-events-none absolute inset-[3px] flex items-center justify-center rounded-[3px] border text-[10px] font-extrabold leading-none text-white sm:text-xs", enchanted ? "border-purple-400 shadow-[0_0_8px_rgba(168,85,247,0.8)]" : "border-black/40")}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 55% 48%), hsl(${(hue + 40) % 360} 55% 30%))` }}
    >
      <span className="drop-shadow-[0_1px_0_rgba(0,0,0,0.8)]">{initialsOf(item.id)}</span>
      {item.count > 1 && <span className="absolute -bottom-0.5 right-0.5 text-[11px] font-bold tabular-nums text-white drop-shadow-[1px_1px_0_#000]">{item.count}</span>}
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
  const id = `${section}:${slot}`;
  const drag = useDraggable({ id, disabled: !item || disabled });
  const drop = useDroppable({ id, disabled });
  const aria = item ? `${sectionLabel(section)} slot ${label ?? slot}: ${item.count} × ${nameOf(item)}. Press space to pick up, or use the remove button.` : `Empty ${sectionLabel(section).toLowerCase()} slot ${label ?? slot}. Click to give an item.`;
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
          "absolute inset-0 touch-none rounded-[4px] border-2 border-b-white/20 border-l-black/60 border-r-white/20 border-t-black/60 bg-[#8b8b8b]/25 bg-zinc-800 shadow-inner outline-none transition focus-visible:ring-2 focus-visible:ring-brand",
          drop.isOver && "bg-brand/30 ring-2 ring-brand/70",
          drag.isDragging && "opacity-40",
          !item && !disabled && "hover:bg-zinc-700",
        )}
        {...drag.attributes}
        {...drag.listeners}
      >
        {item && <ItemTile item={item} />}
      </button>
      {item && !disabled && (
        <button
          type="button"
          aria-label={`Remove ${nameOf(item)} from ${sectionLabel(section).toLowerCase()} slot ${label ?? slot}`}
          data-testid={`inv-clear-${section}-${slot}`}
          onClick={onClear}
          className="absolute -right-1 -top-1 z-10 hidden rounded-full bg-red-600 p-0.5 text-white shadow group-focus-within:block group-hover:block"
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
    <Modal open={open} onClose={onClose} title={existing ? "Edit item" : "Give item"}>
      <div className="space-y-3">
        <p className="text-xs text-zinc-400">
          {target ? `${sectionLabel(target.section)} slot ${ARMOR_LABEL[target.slot] ?? target.slot}` : ""}
          {existing ? " — changing only the quantity keeps enchantments; picking another item replaces the stack." : ""}
        </p>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input data-testid="item-search" className="input pl-9" placeholder="Search items or type a custom id (mod:item)" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search items" autoFocus />
        </div>
        <ul className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-white/10 p-1 scrollbar-thin" aria-label="Items">
          {customId && (
            <li>
              <button type="button" data-testid="item-custom" onClick={() => { setPicked(customId); setCount((c) => Math.min(c, maxStackSize(customId))); }} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-white/5", picked === customId && "bg-brand/15")}>
                <span className="font-mono text-xs text-zinc-300">Use custom id</span> <span className="font-mono text-brand">{customId}</span>
              </button>
            </li>
          )}
          {results.map((i) => (
            <li key={i.id}>
              <button type="button" data-testid={`item-option-${i.id.replace("minecraft:", "")}`} onClick={() => { setPicked(i.id); setCount((c) => Math.min(c, maxStackSize(i.id))); }} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-white/5", picked === i.id && "bg-brand/15")}>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[10px] font-extrabold text-white" style={{ background: `hsl(${hueOf(i.id)} 50% 38%)` }}>{initialsOf(i.id)}</span>
                <span className="flex-1 truncate text-zinc-100">{i.name}</span>
                <span className="hidden truncate font-mono text-[11px] text-zinc-500 sm:block">{i.id}</span>
              </button>
            </li>
          ))}
          {results.length === 0 && !customId && <li className="px-2 py-3 text-center text-sm text-zinc-500">No match — type a full id like mod:ruby to use a custom item.</li>}
        </ul>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="label">Quantity (1–{max})</span>
            <input data-testid="item-quantity" type="number" min={1} max={max} className="input w-28 tabular-nums" value={Number.isNaN(count) ? "" : count} onChange={(e) => setCount(e.target.value === "" ? NaN : Math.floor(Number(e.target.value)))} />
          </label>
          <div className="min-w-0 flex-1 truncate text-sm text-zinc-400">{picked ? <>Selected: <span className="text-zinc-100">{itemDisplayName(picked)}</span></> : "Pick an item"}</div>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" data-testid="give-item" className="btn-primary" disabled={!valid} onClick={() => onSubmit(normalizeItemId(picked), count)}>
            {existing ? "Save item" : "Give item"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function InventoryEditor({ serverId, player, open, onClose }: { serverId: string; player: EditorPlayer | null; open: boolean; onClose: () => void }) {
  return (
    <Drawer open={open} onClose={onClose} title={player ? `${player.name}'s inventory` : "Inventory"}>
      {player && <EditorBody key={player.uuid} serverId={serverId} player={player} />}
    </Drawer>
  );
}

function EditorBody({ serverId, player }: { serverId: string; player: EditorPlayer }) {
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
      else setError(r.ok ? "Couldn't load inventory" : r.error);
    });
    return () => {
      alive = false;
    };
  }, [serverId, player.uuid, apply]);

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
  const confirmText =
    confirm === "inventory" ? `Remove every item (including armor and off-hand) from ${player.name}'s inventory?`
    : confirm === "ender" ? `Remove every item from ${player.name}'s ender chest?`
    : `Replace ${player.name}'s current data with the saved .bak backup? The current data becomes the new backup, so you can switch back.`;

  return (
    <div data-testid="inventory-editor" className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`https://mc-heads.net/avatar/${encodeURIComponent(player.name)}/48`} alt="" className="h-12 w-12 rounded-md bg-white/5" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-base font-bold text-white">{player.name}</span>
            <span className={cn("badge", meta.online ? "bg-emerald-500/15 text-emerald-300" : "bg-zinc-500/20 text-zinc-300")} data-testid="inv-online-badge">{meta.online ? "Online" : "Offline"}</span>
          </div>
          <div className="mt-1 max-w-full overflow-hidden"><CopyButton value={player.uuid} label={player.uuid} /></div>
        </div>
        {meta.hasBackup && (
          <button type="button" className="btn-ghost btn-sm" data-testid="restore-backup" disabled={busy} onClick={() => setConfirm("restore")}>
            <History className="h-3.5 w-3.5" /> Restore .bak backup
          </button>
        )}
      </div>

      {meta.online && <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">This player is online. Saving a change kicks them first so the server doesn&apos;t overwrite it; they can rejoin right away.</p>}

      {error ? (
        <EmptyState icon={<UserX className="h-8 w-8" />} title={error}>Ask them to join this world once, then try again.</EmptyState>
      ) : !data ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading inventory…</div>
      ) : (
        <>
          <Tabs tabs={[{ id: "inventory", label: "Inventory & armor" }, { id: "ender", label: "Ender chest" }]} value={tab} onChange={setTab} />
          <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
            <div className={cn("rounded-2xl border border-black/50 bg-[#2b2b2b] p-3 shadow-inner sm:p-4", busy && "opacity-80")} aria-busy={busy}>
              {tab === "inventory" ? (
                <div className="flex flex-col gap-4 sm:flex-row">
                  <div className="flex shrink-0 flex-row gap-1.5 sm:w-14 sm:flex-col">
                    {ARMOR_SLOTS.map((s) => (
                      <div key={s} className="w-12 sm:w-full"><div className="mb-0.5 truncate text-center text-[9px] uppercase tracking-wide text-zinc-500">{ARMOR_LABEL[s]}</div>{renderSlot("inventory", s, ARMOR_LABEL[s])}</div>
                    ))}
                    <div className="w-12 sm:w-full"><div className="mb-0.5 truncate text-center text-[9px] uppercase tracking-wide text-zinc-500">Off-hand</div>{renderSlot("inventory", SLOT_OFFHAND, "Off-hand")}</div>
                  </div>
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="grid grid-cols-9 gap-1" data-testid="inv-main">{Array.from({ length: 27 }, (_, i) => renderSlot("inventory", 9 + i))}</div>
                    <div className="grid grid-cols-9 gap-1" data-testid="inv-hotbar">{Array.from({ length: 9 }, (_, i) => renderSlot("inventory", i, `hotbar ${i + 1}`))}</div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-9 gap-1" data-testid="ender-grid">{Array.from({ length: 27 }, (_, i) => renderSlot("ender", i))}</div>
              )}
            </div>
            <DragOverlay dropAnimation={null}>{dragging ? <div className="relative h-12 w-12 rounded border-2 border-white/30 bg-zinc-800"><ItemTile item={dragging} /></div> : null}</DragOverlay>
          </DndContext>
          <div className="flex flex-wrap gap-2">
            {tab === "inventory" ? (
              <button type="button" className="btn-danger btn-sm" data-testid="clear-inventory" disabled={busy || !data.inventory.length} onClick={() => setConfirm("inventory")}><Eraser className="h-3.5 w-3.5" /> Clear entire inventory</button>
            ) : (
              <button type="button" className="btn-danger btn-sm" data-testid="clear-ender" disabled={busy || !data.ender.length} onClick={() => setConfirm("ender")}><Eraser className="h-3.5 w-3.5" /> Clear ender chest</button>
            )}
          </div>
          <p className="text-xs text-zinc-500">Click an empty slot to give an item, drag stacks between slots (including the ender chest), or hover a stack to remove it. Every edit keeps a .bak copy of the previous file.</p>
        </>
      )}

      {tip && (
        <div role="tooltip" className="pointer-events-none fixed z-[70] max-w-[240px] -translate-x-1/2 -translate-y-full rounded-lg border border-purple-500/40 bg-[#1a0f2e]/95 px-3 py-2 text-xs shadow-xl" style={{ left: Math.min(Math.max(tip.x, 130), (typeof window !== "undefined" ? window.innerWidth : 1000) - 130), top: tip.y - 6 }}>
          <div className={cn("font-bold", tip.item.enchantments.length ? "text-cyan-300" : "text-white")}>{nameOf(tip.item)}</div>
          {tip.item.displayName && <div className="text-zinc-400">{itemDisplayName(tip.item.id)}</div>}
          {tip.item.enchantments.map((e) => (
            <div key={e.id} className="text-purple-300">{itemDisplayName(e.id)} {levelRoman(e.level)}</div>
          ))}
          <div className="mt-1 text-zinc-300">Count: {tip.item.count}</div>
          {tip.item.damage !== undefined && <div className="text-zinc-300">Durability used: {tip.item.damage}</div>}
          <div className="font-mono text-[10px] text-zinc-500">{tip.item.id}</div>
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

      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm === "restore" ? "Restore backup" : confirm === "ender" ? "Clear ender chest" : "Clear inventory"}>
        <p className="text-sm text-zinc-300">{confirmText}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => setConfirm(null)}>Cancel</button>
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
            {confirm === "restore" ? "Restore backup" : "Yes, clear it"}
          </button>
        </div>
      </Modal>
    </div>
  );
}
