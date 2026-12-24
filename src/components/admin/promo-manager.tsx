"use client";

import { useEffect, useMemo, useState } from "react";
import { DndContext, DragOverlay, closestCenter, useDraggable, useDroppable, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Megaphone, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { useDndSensors, SortableItem, DragHandle } from "@/components/dnd";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Field, Modal, Toggle } from "@/components/ui/primitives";
import { OptimisticToggle } from "@/components/ui/optimistic-toggle";
import { deletePromo, savePromo } from "@/actions/admin/ops";
import { savePromoBarText, savePromoQueue, setPromoBarEnabled } from "@/actions/admin/promo-queue";
import { queuedIds } from "@/lib/promo-queue";
import { formatMoney } from "@/lib/money";
import { cn, shortDate } from "@/lib/utils";

export type PromoRow = {
  id: string; code: string; type: "PERCENT" | "FIXED"; value: number; maxUses: number | null; uses: number; expiresAt: string | null; active: boolean;
  barQueueOrder: number | null; barTextEn: string | null; barTextAr: string | null;
};
type Draft = Omit<PromoRow, "id" | "uses" | "barQueueOrder" | "barTextEn" | "barTextAr"> & { id?: string };

const QUEUE_ID = "promo-queue-drop";

function discountLabel(p: PromoRow, currency: string) {
  return p.type === "PERCENT" ? `${p.value}%` : formatMoney(p.value, currency);
}

function AvailableChip({ p, currency, onAdd }: { p: PromoRow; currency: string; onAdd: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: `avail:${p.id}` });
  return (
    <div
      ref={setNodeRef}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
      className={cn("flex items-center gap-2 rounded-xl border border-border-subtle bg-bg-surface px-3 py-2 text-sm", isDragging && "opacity-40")}
      data-testid={`promo-available-${p.code}`}
    >
      <DragHandle attributes={attributes as unknown as Record<string, unknown>} listeners={listeners} />
      <span className="font-mono font-semibold text-text-primary">{p.code}</span>
      <span className="text-xs text-text-secondary">{discountLabel(p, currency)}</span>
      <button type="button" className="btn-ghost btn-sm ms-auto" onClick={onAdd} aria-label={`Add ${p.code} to queue`}><Plus className="h-3.5 w-3.5" /> Queue</button>
    </div>
  );
}

function QueueItem({ p, index, currency, onRemove, onSaveText, pending }: { p: PromoRow; index: number; currency: string; onRemove: () => void; onSaveText: (en: string, ar: string) => void; pending: boolean }) {
  const [en, setEn] = useState(p.barTextEn ?? "");
  const [ar, setAr] = useState(p.barTextAr ?? "");
  useEffect(() => {
    setEn(p.barTextEn ?? "");
    setAr(p.barTextAr ?? "");
  }, [p.barTextEn, p.barTextAr]);
  const dirty = en !== (p.barTextEn ?? "") || ar !== (p.barTextAr ?? "");
  return (
    <SortableItem id={`q:${p.id}`}>
      {(h) => (
        <div className="rounded-xl border border-border-subtle bg-bg-surface p-3" data-testid={`promo-queue-item-${p.code}`}>
          <div className="flex flex-wrap items-center gap-2">
            <DragHandle attributes={h.attributes} listeners={h.listeners} />
            <span className="w-6 text-center font-mono text-xs text-text-secondary">#{index + 1}</span>
            <span className="font-mono font-semibold text-text-primary">{p.code}</span>
            <span className="text-xs text-text-secondary">{discountLabel(p, currency)}</span>
            {index === 0 && <span className="badge bg-bg-elevated text-text-primary">Showing first</span>}
            {!p.active && <span className="badge bg-text-secondary/15 text-text-secondary">inactive, skipped</span>}
            <button type="button" className="ms-auto rounded p-1 text-text-secondary hover:text-status-offline" onClick={onRemove} aria-label={`Remove ${p.code} from queue`}><X className="h-4 w-4" /></button>
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <input className="input" maxLength={160} value={en} onChange={(e) => setEn(e.target.value)} placeholder="Bar text (English)" aria-label={`${p.code} bar text English`} />
            <input className="input" dir="rtl" maxLength={160} value={ar} onChange={(e) => setAr(e.target.value)} placeholder="نص الشريط (العربية)" aria-label={`${p.code} bar text Arabic`} />
          </div>
          {dirty && <button type="button" className="btn-primary btn-sm mt-2" disabled={pending} onClick={() => onSaveText(en, ar)}><Save className="h-3.5 w-3.5" /> Save text</button>}
        </div>
      )}
    </SortableItem>
  );
}

function QueueDrop({ children, empty }: { children: React.ReactNode; empty: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: QUEUE_ID });
  return (
    <div ref={setNodeRef} className={cn("min-h-24 space-y-2 rounded-2xl border border-dashed p-3 transition-colors", isOver ? "border-border-strong bg-bg-elevated" : "border-border-strong")}>
      {children}
      {empty && <p className="py-4 text-center text-sm text-text-secondary">Drag a promo code here to start a campaign. The storefront shows the first active code in the queue.</p>}
    </div>
  );
}

/** Promo code CRUD + drag-and-drop campaign queue (PromoCode.barQueueOrder, null = not queued). */
export function PromoManager({ promos, currency, barEnabled }: { promos: PromoRow[]; currency: string; barEnabled: boolean }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const sensors = useDndSensors();
  const [edit, setEdit] = useState<Draft | null>(null);
  const [queue, setQueue] = useState<string[]>(() => queuedIds(promos));
  const [dragId, setDragId] = useState<string | null>(null);
  const byId = useMemo(() => new Map(promos.map((p) => [p.id, p])), [promos]);
  const serverQueue = useMemo(() => queuedIds(promos).join(","), [promos]);
  useEffect(() => setQueue(serverQueue ? serverQueue.split(",") : []), [serverQueue]);
  const available = promos.filter((p) => !queue.includes(p.id));

  async function commit(next: string[]) {
    const prev = queue;
    setQueue(next);
    const r = await run(() => savePromoQueue(next), { refresh: true });
    if (!r.ok) setQueue(prev);
  }

  function onStart(e: DragStartEvent) {
    setDragId(String(e.active.id));
  }
  function onEnd(e: DragEndEvent) {
    setDragId(null);
    const { active, over } = e;
    if (!over) return;
    const a = String(active.id);
    const o = String(over.id);
    if (a.startsWith("avail:")) {
      const id = a.slice(6);
      const at = o.startsWith("q:") ? queue.indexOf(o.slice(2)) : queue.length;
      const next = [...queue];
      next.splice(at < 0 ? queue.length : at, 0, id);
      void commit(next);
    } else if (a.startsWith("q:") && o.startsWith("q:") && a !== o) {
      void commit(arrayMove(queue, queue.indexOf(a.slice(2)), queue.indexOf(o.slice(2))));
    } else if (a.startsWith("q:") && o === QUEUE_ID) {
      void commit([...queue.filter((x) => x !== a.slice(2)), a.slice(2)]);
    }
  }

  const dragged = dragId?.startsWith("avail:") ? byId.get(dragId.slice(6)) : null;

  return (
    <div className="space-y-6">
      <section className="card card-pad space-y-4" data-testid="promo-queue-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary"><Megaphone className="h-4 w-4 text-text-primary" /> Storefront promo bar &amp; campaign queue</h2>
            <p className="text-xs text-text-secondary">Drag codes into the queue and reorder them. The promo bar shows the first <b>active, unexpired</b> code in the queue with its own English / Arabic text. Codes outside the queue are never advertised.</p>
          </div>
          <div data-testid="promo-bar-switch"><OptimisticToggle checked={barEnabled} action={(v) => setPromoBarEnabled(v)} label="Promo bar on" /></div>
        </div>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onStart} onDragEnd={onEnd} onDragCancel={() => setDragId(null)}>
          <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">Not queued</h3>
              <div className="space-y-2">
                {available.map((p) => <AvailableChip key={p.id} p={p} currency={currency} onAdd={() => void commit([...queue, p.id])} />)}
                {!available.length && <p className="text-sm text-text-secondary">{promos.length ? "Every code is queued." : "Create a promo code below first."}</p>}
              </div>
            </div>
            <div data-testid="promo-queue">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">Queue (top = shown first)</h3>
              <QueueDrop empty={!queue.length}>
                <SortableContext items={queue.map((id) => `q:${id}`)} strategy={verticalListSortingStrategy}>
                  {queue.map((id, i) => {
                    const p = byId.get(id);
                    if (!p) return null;
                    return (
                      <QueueItem
                        key={id}
                        p={p}
                        index={i}
                        currency={currency}
                        pending={pending}
                        onRemove={() => void commit(queue.filter((x) => x !== id))}
                        onSaveText={(en, ar) => void run(() => savePromoBarText(id, { en, ar }))}
                      />
                    );
                  })}
                </SortableContext>
              </QueueDrop>
            </div>
          </div>
          <DragOverlay>{dragged ? <div className="rounded-xl border border-border-strong bg-bg-surface px-3 py-2 font-mono font-semibold text-text-primary">{dragged.code}</div> : null}</DragOverlay>
        </DndContext>
      </section>

      <section className="space-y-3" data-testid="promo-codes">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-text-primary">Promo codes</h2>
          <button className="btn-primary" data-testid="promo-new" onClick={() => setEdit({ code: "", type: "PERCENT", value: 10, maxUses: null, expiresAt: null, active: true })}><Plus className="h-4 w-4" /> New promo code</button>
        </div>
        <div className="card table-scroll table-scroll-sticky">
          <table className="data-table">
            <thead><tr><th>Code</th><th>Discount</th><th>Uses</th><th>Expires</th><th>Active</th><th /></tr></thead>
            <tbody>
              {promos.map((p) => (
                <tr key={p.id} className={cn(!p.active && "opacity-60")} data-testid={`promo-row-${p.code}`}>
                  <td className="font-mono font-semibold text-text-primary">{p.code}{p.barQueueOrder !== null && <span className="badge ms-2 bg-bg-elevated text-text-primary">queued</span>}</td>
                  <td>{discountLabel(p, currency)}</td>
                  <td className="tabular-nums">{p.uses}{p.maxUses ? ` / ${p.maxUses}` : ""}</td>
                  <td className="text-xs">{p.expiresAt ? shortDate(p.expiresAt) : "never"}</td>
                  <td><OptimisticToggle checked={p.active} ariaLabel={`Promo ${p.code} active`} action={(v) => savePromo({ id: p.id, code: p.code, type: p.type, value: p.value, maxUses: p.maxUses, expiresAt: p.expiresAt, active: v })} /></td>
                  <td className="whitespace-nowrap text-right">
                    <button className="btn-ghost btn-sm" onClick={() => setEdit({ id: p.id, code: p.code, type: p.type, value: p.value, maxUses: p.maxUses, expiresAt: p.expiresAt, active: p.active })} aria-label={`Edit ${p.code}`}><Pencil className="h-3.5 w-3.5" /></button>
                    <button
                      className="btn-ghost btn-sm ms-1 hover:!text-status-offline"
                      aria-label={`Delete ${p.code}`}
                      onClick={async () => {
                        if (await confirm({ title: `Delete promo ${p.code}?`, body: `${p.uses} past redemption(s) will be removed with it. This cannot be undone.`, confirmLabel: "Delete code" })) void run(() => deletePromo(p.id));
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {promos.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-text-secondary">No promo codes yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Edit ${edit.code}` : "New promo code"}>
        {edit && (
          <form
            className="grid gap-3 sm:grid-cols-2"
            data-testid="promo-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await run(() => savePromo({ id: edit.id, code: edit.code, type: edit.type, value: edit.value, maxUses: edit.maxUses, expiresAt: edit.expiresAt, active: edit.active }));
              if (r.ok) setEdit(null);
            }}
          >
            <Field label="Code"><input className="input font-mono uppercase" name="code" value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase() })} required /></Field>
            <Field label="Type">
              <select className="input" name="type" value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value as Draft["type"], value: e.target.value === "FIXED" ? 1000 : 10 })}>
                <option value="PERCENT">Percentage (%)</option>
                <option value="FIXED">Fixed amount ({currency})</option>
              </select>
            </Field>
            <Field label={edit.type === "PERCENT" ? "Percent off" : `Amount off (${currency})`}>
              <input className="input" name="value" type="number" min={edit.type === "PERCENT" ? 1 : 0.01} max={edit.type === "PERCENT" ? 100 : undefined} step={edit.type === "PERCENT" ? 1 : 0.01} value={edit.type === "PERCENT" ? edit.value : edit.value / 100} onChange={(e) => setEdit({ ...edit, value: edit.type === "PERCENT" ? Number(e.target.value) : Math.round(Number(e.target.value) * 100) })} required />
            </Field>
            <Field label="Max uses (blank = unlimited)"><input className="input" name="maxUses" type="number" min={1} value={edit.maxUses ?? ""} onChange={(e) => setEdit({ ...edit, maxUses: e.target.value ? Number(e.target.value) : null })} /></Field>
            <Field label="Expiry date"><input className="input" name="expiresAt" type="date" value={edit.expiresAt?.slice(0, 10) ?? ""} onChange={(e) => setEdit({ ...edit, expiresAt: e.target.value ? new Date(`${e.target.value}T23:59:59+03:00`).toISOString() : null })} /></Field>
            <div className="flex items-end"><Toggle checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label="Active" /></div>
            <div className="sm:col-span-2"><button className="btn-primary w-full" disabled={pending}><Save className="h-4 w-4" /> Save promo</button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}
