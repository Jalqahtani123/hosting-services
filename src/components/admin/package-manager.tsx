"use client";

import { useEffect, useState } from "react";
import { DndContext, closestCenter, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Cpu, HardDrive, Loader2, MemoryStick, Package, Pencil, Plus, Trash2, Users } from "lucide-react";
import { DragHandle, SortableItem, useDndSensors } from "@/components/dnd";
import { Field, Modal, Toggle } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { createPackage, deletePackage, reorderPackages, setPackageVisible, updatePackage } from "@/actions/admin/packages";
import { setPackageMode } from "@/actions/admin/plan-config";
import { PACKAGE_LIMITS, minorToQar, packageSoldOut, validatePackageInput, type StorePackage } from "@/lib/packages";
import { formatMoney } from "@/lib/money";

type Draft = { name: string; nameAr: string; description: string; priceQar: string; ramGb: string; vcpu: string; maxPlayers: string; storageGb: string };

const EMPTY: Draft = { name: "", nameAr: "", description: "", priceQar: "", ramGb: "4", vcpu: "2", maxPlayers: "40", storageGb: "40" };

const draftOf = (p: StorePackage): Draft => ({
  name: p.name,
  nameAr: p.nameAr,
  description: p.description,
  priceQar: String(minorToQar(p.priceMinor)),
  ramGb: String(p.ramGb),
  vcpu: String(p.vcpu),
  maxPlayers: String(p.maxPlayers),
  storageGb: String(p.storageGb),
});

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
const toInput = (d: Draft) => ({ name: d.name, nameAr: d.nameAr, description: d.description, priceQar: num(d.priceQar), ramGb: num(d.ramGb), vcpu: num(d.vcpu), maxPlayers: num(d.maxPlayers), storageGb: num(d.storageGb) });

function Spec({ icon: Icon, children, label }: { icon: typeof Cpu; children: React.ReactNode; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-lg border border-border-subtle px-2 py-1 text-xs text-text-secondary" title={label}>
      <Icon className="h-3.5 w-3.5 text-accent-primary" aria-hidden />
      <span className="tabular-nums">{children}</span>
    </span>
  );
}

function PackageRow({ pkg, currency, soldOut, busy, onEdit, onDelete, onVisible }: { pkg: StorePackage; currency: string; soldOut: boolean; busy: boolean; onEdit: () => void; onDelete: () => void; onVisible: (v: boolean) => void }) {
  return (
    <SortableItem id={pkg.id}>
      {(handle) => (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 card-2 p-3" data-testid={`package-row-${pkg.id}`} data-visible={pkg.visible}>
          <DragHandle attributes={handle.attributes} listeners={handle.listeners} />
          <div className="min-w-0 flex-1 basis-40">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate font-semibold text-text-primary" data-testid="package-name">{pkg.name}</span>
              {pkg.nameAr && <span className="truncate text-sm text-text-secondary" dir="rtl">{pkg.nameAr}</span>}
              {soldOut && <span className="badge bg-status-pending/15 text-status-pending" data-testid="package-soldout">Sold out, needs more free RAM</span>}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <Spec icon={MemoryStick} label="RAM">{pkg.ramGb} GB</Spec>
              <Spec icon={Cpu} label="vCPU">{pkg.vcpu} vCPU</Spec>
              <Spec icon={Users} label="Max players">{pkg.maxPlayers} players</Spec>
              <Spec icon={HardDrive} label="NVMe storage">{pkg.storageGb} GB NVMe</Spec>
            </div>
          </div>
          <div className="text-end">
            <div className="num font-semibold text-text-primary" dir="ltr">{formatMoney(pkg.priceMinor, currency)}</div>
            <div className="text-[11px] text-text-secondary">/ month</div>
          </div>
          <div className="ms-auto flex items-center gap-2">
            <Toggle checked={pkg.visible} onChange={onVisible} disabled={busy} label={<span className="text-xs text-text-secondary">{pkg.visible ? "Visible" : "Hidden"}</span>} />
            <button type="button" className="btn-ghost btn-sm" onClick={onEdit} aria-label={`Edit ${pkg.name}`} data-testid="package-edit"><Pencil className="h-3.5 w-3.5" /></button>
            <button type="button" className="btn-ghost btn-sm text-status-offline" onClick={onDelete} disabled={busy} aria-label={`Delete ${pkg.name}`} data-testid="package-delete"><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      )}
    </SortableItem>
  );
}

export function PackageManager({ packages, currency, maxRamGb, remainingRamGb, packageMode = "PACKAGES_AND_SLIDER" }: { packages: StorePackage[]; currency: string; maxRamGb: number; remainingRamGb: number; packageMode?: string }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const sensors = useDndSensors();
  const [list, setList] = useState(packages);
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft; touched?: boolean } | null>(null);
  useEffect(() => setList(packages), [packages]);

  const problem = editing ? validatePackageInput(toInput(editing.draft), maxRamGb) : null;
  const set = (k: keyof Draft, v: string) => setEditing((e) => (e ? { ...e, touched: true, draft: { ...e.draft, [k]: v } } : e));

  async function save() {
    if (!editing || problem) return;
    const input = toInput(editing.draft);
    const res = await run(() => (editing.id ? updatePackage(editing.id, input) : createPackage(input)));
    if (res.ok) setEditing(null);
  }

  async function remove(p: StorePackage) {
    const yes = await confirm({
      title: `Delete “${p.name}”?`,
      body: "The package disappears from the storefront. Servers already bought from it keep their specs and keep running.",
      confirmLabel: "Delete package",
      typed: p.name,
    });
    if (yes) await run(() => deletePackage(p.id));
  }

  async function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = list.findIndex((p) => p.id === active.id);
    const to = list.findIndex((p) => p.id === over.id);
    if (from < 0 || to < 0) return;
    const prev = list;
    const next = arrayMove(list, from, to);
    setList(next);
    const res = await run(() => reorderPackages(next.map((p) => p.id)), { silent: true });
    if (!res.ok) setList(prev);
  }

  return (
    <section className="card card-pad space-y-4" data-testid="package-manager">
      {packageMode === "SLIDER_ONLY" && list.some((p) => p.visible) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-pending/40 bg-status-pending/15 px-4 py-3 text-sm text-status-pending" data-testid="packages-hidden-banner">
          <span><b>Customers can&apos;t see these packages.</b> Your store is set to &ldquo;custom builder only&rdquo;, so only the RAM slider is shown. Switch it on to list them on the Plans page.</span>
          <button type="button" className="btn-primary min-h-11 sm:min-h-9" disabled={pending} onClick={() => void run(() => setPackageMode("PACKAGES_AND_SLIDER"))} data-testid="show-packages">Show packages to customers</button>
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-base font-semibold text-text-primary"><Package className="h-4 w-4 text-text-secondary" /> Packages</h3>
          <p className="mt-1 text-sm text-text-secondary">Fixed bundles of price, RAM, vCPU, player slots and NVMe. Drag to reorder; the first visible package is shown first to customers.</p>
        </div>
        <button type="button" className="btn-primary btn-sm" onClick={() => setEditing({ id: null, draft: { ...EMPTY } })} data-testid="package-new"><Plus className="h-4 w-4" /> New package</button>
      </div>

      {list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-subtle p-6 text-center text-sm text-text-secondary" data-testid="package-empty">No packages yet. Create one, then switch it to Visible to sell it.</div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={list.map((p) => p.id)} strategy={verticalListSortingStrategy}>
            <div className="space-y-2" data-testid="package-list">
              {list.map((p) => (
                <PackageRow
                  key={p.id}
                  pkg={p}
                  currency={currency}
                  soldOut={packageSoldOut(p, remainingRamGb)}
                  busy={pending}
                  onEdit={() => setEditing({ id: p.id, draft: draftOf(p) })}
                  onDelete={() => remove(p)}
                  onVisible={(v) => {
                    setList((l) => l.map((x) => (x.id === p.id ? { ...x, visible: v } : x)));
                    void run(() => setPackageVisible(p.id, v));
                  }}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? "Edit package" : "New package"} wide>
        {editing && (
          <form
            className="space-y-4"
            data-testid="package-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Name (English)"><input className="input" value={editing.draft.name} maxLength={60} onChange={(e) => set("name", e.target.value)} data-testid="pkg-name" /></Field>
              <Field label="Name (Arabic)"><input className="input" dir="rtl" value={editing.draft.nameAr} maxLength={80} onChange={(e) => set("nameAr", e.target.value)} data-testid="pkg-name-ar" /></Field>
            </div>
            <Field label="Short description (optional)"><input className="input" value={editing.draft.description} maxLength={240} onChange={(e) => set("description", e.target.value)} /></Field>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <Field label={`Monthly price (${currency})`} hint="Decimals allowed, e.g. 24.50">
                <input className="input tabular-nums" type="number" inputMode="decimal" min={0} step="0.01" value={editing.draft.priceQar} onChange={(e) => set("priceQar", e.target.value)} data-testid="pkg-price" />
              </Field>
              <Field label="RAM (GB)" hint={`Up to ${maxRamGb} GB`}>
                <input className="input tabular-nums" type="number" inputMode="numeric" min={1} max={maxRamGb} step={1} value={editing.draft.ramGb} onChange={(e) => set("ramGb", e.target.value)} data-testid="pkg-ram" />
              </Field>
              <Field label="vCPU cores" hint={`${PACKAGE_LIMITS.vcpu.min}–${PACKAGE_LIMITS.vcpu.max}`}>
                <input className="input tabular-nums" type="number" inputMode="numeric" min={PACKAGE_LIMITS.vcpu.min} max={PACKAGE_LIMITS.vcpu.max} step={1} value={editing.draft.vcpu} onChange={(e) => set("vcpu", e.target.value)} data-testid="pkg-vcpu" />
              </Field>
              <Field label="Max players" hint={`${PACKAGE_LIMITS.players.min}–${PACKAGE_LIMITS.players.max}`}>
                <input className="input tabular-nums" type="number" inputMode="numeric" min={PACKAGE_LIMITS.players.min} max={PACKAGE_LIMITS.players.max} step={1} value={editing.draft.maxPlayers} onChange={(e) => set("maxPlayers", e.target.value)} data-testid="pkg-players" />
              </Field>
              <Field label="NVMe storage (GB)">
                <input className="input tabular-nums" type="number" inputMode="numeric" min={1} step={1} value={editing.draft.storageGb} onChange={(e) => set("storageGb", e.target.value)} data-testid="pkg-storage" />
              </Field>
            </div>
            {problem && (editing?.id || editing?.touched) && <p className="text-sm text-status-offline" data-testid="pkg-problem">{problem}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={pending || !!problem} data-testid="pkg-save">
                {pending && <Loader2 className="h-4 w-4 animate-spin" />} {editing.id ? "Save package" : "Create package"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </section>
  );
}
