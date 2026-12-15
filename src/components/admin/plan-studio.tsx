"use client";

import { useState } from "react";
import { DndContext, DragOverlay, closestCorners, type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent } from "@dnd-kit/core";
import { SortableContext, horizontalListSortingStrategy, verticalListSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { Plus, Save, Trash2, X, Star, Eye, EyeOff, GripVertical } from "lucide-react";
import { useDndSensors, SortableItem, DragHandle, Droppable } from "@/components/dnd";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Toggle } from "@/components/ui/primitives";
import { deletePlan, saveAddons, savePlans } from "@/actions/admin/catalog";
import { cn, uid } from "@/lib/utils";

type Feature = { id: string; text: string };
type PlanDraft = {
  key: string; id?: string; slug?: string; name: string; tagline: string | null; badge: string | null; price: number; ramGb: number; cpuCores: number;
  storageGb: number; databases: number; backupSlots: number; features: Feature[]; highlight: boolean; active: boolean; servers: number;
};
type AddonDraft = { key: string; id?: string; slug?: string; kind: "CUSTOM_SUBDOMAIN" | "DEDICATED_IP" | "EXTRA_BACKUPS" | "OTHER"; name: string; description: string | null; price: number; active: boolean };

type PlanIn = Omit<PlanDraft, "key" | "features"> & { id: string; features: string[] };
type AddonIn = Omit<AddonDraft, "key" | "kind"> & { id: string; kind: string };

const BADGES = ["", "Most Popular", "Best Value", "New", "Limited"];

const collision: CollisionDetection = (args) => {
  const isPlan = String(args.active.id).startsWith("plan:");
  return closestCorners({
    ...args,
    droppableContainers: args.droppableContainers.filter((c) => String(c.id).startsWith("plan:") === isPlan),
  });
};

function NumField({ label, value, onChange, step = 1, suffix }: { label: string; value: number; onChange: (v: number) => void; step?: number; suffix?: string }) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-wide text-zinc-500">{label}</span>
      <div className="flex items-center rounded-lg border border-white/10 bg-zinc-950/70 focus-within:border-brand">
        <input type="number" step={step} min={0} className="w-full bg-transparent px-2 py-1 font-mono text-sm outline-none" value={value} onChange={(e) => onChange(Number(e.target.value))} />
        {suffix && <span className="pr-2 text-xs text-zinc-500">{suffix}</span>}
      </div>
    </label>
  );
}

export function PlanStudio({ currency, plans: initialPlans, addons: initialAddons }: { currency: string; plans: PlanIn[]; addons: AddonIn[] }) {
  const confirm = useConfirm();
  const sensors = useDndSensors();
  const { run, pending } = useAction();
  const [plans, setPlans] = useState<PlanDraft[]>(() => initialPlans.map((p) => ({ ...p, key: p.id, features: p.features.map((t) => ({ id: uid("f"), text: t })) })));
  const [addons, setAddons] = useState<AddonDraft[]>(() => initialAddons.map((a) => ({ ...a, key: a.id, kind: a.kind as AddonDraft["kind"] })));
  const [removedAddons, setRemovedAddons] = useState<string[]>([]);
  const [activeFeature, setActiveFeature] = useState<Feature | null>(null);
  const [dirty, setDirty] = useState(false);

  const update = (key: string, patch: Partial<PlanDraft>) => {
    setPlans((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)));
    setDirty(true);
  };
  const planOfFeature = (fid: string) => plans.find((p) => p.features.some((f) => f.id === fid));

  function onStart(e: DragStartEvent) {
    const id = String(e.active.id);
    if (id.startsWith("feat:")) setActiveFeature(planOfFeature(id.slice(5))?.features.find((f) => f.id === id.slice(5)) ?? null);
  }

  function onOver(e: DragOverEvent) {
    const a = String(e.active.id);
    if (!a.startsWith("feat:") || !e.over) return;
    const fid = a.slice(5);
    const over = String(e.over.id);
    const from = planOfFeature(fid);
    const to = over.startsWith("fc:") ? plans.find((p) => p.key === over.slice(3)) : planOfFeature(over.slice(5));
    if (!from || !to || from.key === to.key) return;
    const feat = from.features.find((f) => f.id === fid)!;
    setPlans((ps) =>
      ps.map((p) => {
        if (p.key === from.key) return { ...p, features: p.features.filter((f) => f.id !== fid) };
        if (p.key === to.key) {
          const idx = over.startsWith("feat:") ? p.features.findIndex((f) => f.id === over.slice(5)) : p.features.length;
          const next = [...p.features];
          next.splice(idx < 0 ? next.length : idx, 0, feat);
          return { ...p, features: next };
        }
        return p;
      }),
    );
    setDirty(true);
  }

  function onEnd(e: DragEndEvent) {
    setActiveFeature(null);
    const a = String(e.active.id);
    if (!e.over) return;
    const over = String(e.over.id);
    if (a.startsWith("plan:") && over.startsWith("plan:") && a !== over) {
      setPlans((ps) => arrayMove(ps, ps.findIndex((p) => `plan:${p.key}` === a), ps.findIndex((p) => `plan:${p.key}` === over)));
      setDirty(true);
    } else if (a.startsWith("feat:") && over.startsWith("feat:") && a !== over) {
      const plan = planOfFeature(a.slice(5));
      if (plan && plan.features.some((f) => f.id === over.slice(5))) {
        update(plan.key, { features: arrayMove(plan.features, plan.features.findIndex((f) => f.id === a.slice(5)), plan.features.findIndex((f) => f.id === over.slice(5))) });
      }
    }
  }

  async function saveAll() {
    const res = await run(() =>
      savePlans(
        plans.map((p) => ({
          id: p.id, slug: p.slug, name: p.name, tagline: p.tagline, badge: p.badge, price: p.price, ramGb: p.ramGb, cpuCores: p.cpuCores,
          storageGb: p.storageGb, databases: p.databases, backupSlots: p.backupSlots, highlight: p.highlight, active: p.active,
          features: p.features.map((f) => f.text.trim()).filter(Boolean),
        })),
      ),
      { refresh: true },
    );
    if (res.ok) {
      const r2 = await run(
        () => saveAddons(addons.map((a) => ({ id: a.id, slug: a.slug, kind: a.kind, name: a.name, description: a.description, price: a.price, active: a.active })), removedAddons),
        { silent: true },
      );
      if (r2.ok) {
        setDirty(false);
        setRemovedAddons([]);
      }
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-white">Plan & add-on studio</h1>
          <p className="text-sm text-zinc-400">Drag cards to set storefront order, drag feature rows inside or between plans, and edit everything inline. Prices in {currency}/month.</p>
        </div>
        <div className="flex gap-2">
          <button
            className="btn-ghost"
            onClick={() => {
              setPlans((ps) => [...ps, { key: uid("new"), name: "New plan", tagline: "", badge: null, price: 3000, ramGb: 4, cpuCores: 2, storageGb: 30, databases: 1, backupSlots: 2, features: [{ id: uid("f"), text: "DDoS protection" }], highlight: false, active: true, servers: 0 }]);
              setDirty(true);
            }}
          >
            <Plus className="h-4 w-4" /> Add plan
          </button>
          <button className="btn-primary" disabled={pending || !dirty} onClick={saveAll}><Save className="h-4 w-4" /> Save & publish</button>
        </div>
      </div>

      <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onStart} onDragOver={onOver} onDragEnd={onEnd}>
        <SortableContext items={plans.map((p) => `plan:${p.key}`)} strategy={horizontalListSortingStrategy}>
          <div className="flex gap-4 overflow-x-auto pb-4 scrollbar-thin">
            {plans.map((p, idx) => (
              <SortableItem key={p.key} id={`plan:${p.key}`} className="w-80 shrink-0">
                {(h) => (
                  <div className={cn("card flex h-full flex-col p-4", p.highlight && "border-brand/60", !p.active && "opacity-60")}>
                    <div className="mb-3 flex items-center gap-2">
                      <DragHandle {...h} />
                      <span className="text-xs text-zinc-500">#{idx + 1}</span>
                      <div className="ml-auto flex items-center gap-1">
                        <button className={cn("rounded p-1", p.highlight ? "text-amber-300" : "text-zinc-500 hover:text-white")} onClick={() => update(p.key, { highlight: !p.highlight })} title="Highlight"><Star className="h-4 w-4" /></button>
                        <button className="rounded p-1 text-zinc-500 hover:text-white" onClick={() => update(p.key, { active: !p.active })} title={p.active ? "Hide from storefront" : "Show on storefront"}>{p.active ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}</button>
                        <button
                          className="rounded p-1 text-zinc-500 hover:text-red-400"
                          title="Delete plan"
                          onClick={async () => {
                            if (!(await confirm({ title: `Delete plan “${p.name}”?`, body: p.servers ? "Servers on this plan keep running; the plan is hidden from the storefront." : "This removes the plan.", confirmLabel: "Delete plan" }))) return;
                            if (p.id) {
                              const r = await run(() => deletePlan(p.id!));
                              if (r.ok && !p.servers) setPlans((ps) => ps.filter((x) => x.key !== p.key));
                              else if (r.ok) update(p.key, { active: false });
                            } else setPlans((ps) => ps.filter((x) => x.key !== p.key));
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    <input className="w-full bg-transparent text-xl font-bold text-white outline-none focus:text-brand" value={p.name} onChange={(e) => update(p.key, { name: e.target.value })} aria-label="Plan name" />
                    <input className="mt-1 w-full bg-transparent text-sm text-zinc-400 outline-none" value={p.tagline ?? ""} placeholder="Tagline…" onChange={(e) => update(p.key, { tagline: e.target.value })} aria-label="Tagline" />
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <NumField label={`Price (${currency})`} step={0.5} value={p.price / 100} onChange={(v) => update(p.key, { price: Math.round(v * 100) })} />
                      <label className="block">
                        <span className="text-[10px] uppercase tracking-wide text-zinc-500">Badge</span>
                        <input list="badge-options" className="w-full rounded-lg border border-white/10 bg-zinc-950/70 px-2 py-1 text-sm outline-none focus:border-brand" value={p.badge ?? ""} onChange={(e) => update(p.key, { badge: e.target.value || null })} />
                      </label>
                      <NumField label="RAM" suffix="GB" value={p.ramGb} onChange={(v) => update(p.key, { ramGb: v })} />
                      <NumField label="vCPU" value={p.cpuCores} onChange={(v) => update(p.key, { cpuCores: v })} />
                      <NumField label="NVMe" suffix="GB" value={p.storageGb} onChange={(v) => update(p.key, { storageGb: v })} />
                      <NumField label="Databases" value={p.databases} onChange={(v) => update(p.key, { databases: v })} />
                      <NumField label="Backups" value={p.backupSlots} onChange={(v) => update(p.key, { backupSlots: v })} />
                      <div className="flex items-end text-xs text-zinc-500">{p.servers} active server(s)</div>
                    </div>
                    <div className="mt-4 flex items-center justify-between">
                      <span className="text-[10px] uppercase tracking-wide text-zinc-500">Features</span>
                      <button className="text-xs text-brand hover:underline" onClick={() => update(p.key, { features: [...p.features, { id: uid("f"), text: "New feature" }] })}>+ Add</button>
                    </div>
                    <Droppable id={`fc:${p.key}`} className="mt-1 min-h-16 flex-1 rounded-xl border border-dashed border-white/10 p-1.5">
                      <SortableContext items={p.features.map((f) => `feat:${f.id}`)} strategy={verticalListSortingStrategy}>
                        {p.features.map((f) => (
                          <SortableItem key={f.id} id={`feat:${f.id}`}>
                            {(fh) => (
                              <div className="group flex items-center gap-1 rounded-lg px-1 py-0.5 hover:bg-white/5">
                                <DragHandle {...fh} className="p-0.5" />
                                <input
                                  className="flex-1 bg-transparent text-sm text-zinc-200 outline-none"
                                  value={f.text}
                                  onChange={(e) => update(p.key, { features: p.features.map((x) => (x.id === f.id ? { ...x, text: e.target.value } : x)) })}
                                  aria-label="Feature"
                                />
                                <button className="invisible rounded p-0.5 text-zinc-500 hover:text-red-400 group-hover:visible" onClick={() => update(p.key, { features: p.features.filter((x) => x.id !== f.id) })} aria-label="Remove feature"><X className="h-3.5 w-3.5" /></button>
                              </div>
                            )}
                          </SortableItem>
                        ))}
                      </SortableContext>
                      {p.features.length === 0 && <p className="py-3 text-center text-xs text-zinc-600">Drop features here</p>}
                    </Droppable>
                  </div>
                )}
              </SortableItem>
            ))}
          </div>
        </SortableContext>
        <DragOverlay>{activeFeature && <div className="card flex items-center gap-2 px-3 py-1.5 text-sm"><GripVertical className="h-4 w-4" />{activeFeature.text}</div>}</DragOverlay>
      </DndContext>
      <datalist id="badge-options">{BADGES.filter(Boolean).map((b) => <option key={b} value={b} />)}</datalist>

      <section className="card card-pad">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">Paid add-ons</h2>
            <p className="text-xs text-zinc-400">Custom Subdomain powers the subdomain picker at checkout; Extra Backups adds 3 slots; Dedicated IP pings staff on Discord to assign an IP.</p>
          </div>
          <button className="btn-ghost btn-sm" onClick={() => { setAddons((a) => [...a, { key: uid("a"), kind: "OTHER", name: "New add-on", description: "", price: 500, active: true }]); setDirty(true); }}><Plus className="h-3.5 w-3.5" /> Add-on</button>
        </div>
        <div className="overflow-x-auto">
        <table className="data-table">
          <thead><tr><th>Name</th><th>Type</th><th>Description</th><th>Price ({currency}/mo)</th><th>Active</th><th /></tr></thead>
          <tbody>
            {addons.map((a) => (
              <tr key={a.key}>
                <td><input className="input !py-1" value={a.name} onChange={(e) => { setAddons((x) => x.map((y) => (y.key === a.key ? { ...y, name: e.target.value } : y))); setDirty(true); }} aria-label="Add-on name" /></td>
                <td>
                  <select className="input !py-1" value={a.kind} disabled={a.kind === "CUSTOM_SUBDOMAIN" && !!a.id} onChange={(e) => { setAddons((x) => x.map((y) => (y.key === a.key ? { ...y, kind: e.target.value as AddonDraft["kind"] } : y))); setDirty(true); }} aria-label="Add-on type">
                    <option value="CUSTOM_SUBDOMAIN">Custom subdomain</option>
                    <option value="DEDICATED_IP">Dedicated IP</option>
                    <option value="EXTRA_BACKUPS">Extra backups</option>
                    <option value="OTHER">Other</option>
                  </select>
                </td>
                <td><input className="input !py-1" value={a.description ?? ""} onChange={(e) => { setAddons((x) => x.map((y) => (y.key === a.key ? { ...y, description: e.target.value } : y))); setDirty(true); }} aria-label="Description" /></td>
                <td className="w-36"><NumField label="" step={0.5} value={a.price / 100} onChange={(v) => { setAddons((x) => x.map((y) => (y.key === a.key ? { ...y, price: Math.round(v * 100) } : y))); setDirty(true); }} /></td>
                <td><Toggle checked={a.active} onChange={(v) => { setAddons((x) => x.map((y) => (y.key === a.key ? { ...y, active: v } : y))); setDirty(true); }} /></td>
                <td className="text-right">
                  {a.kind !== "CUSTOM_SUBDOMAIN" && (
                    <button className="btn-ghost btn-sm hover:!text-red-300" onClick={() => { setAddons((x) => x.filter((y) => y.key !== a.key)); if (a.id) setRemovedAddons((r) => [...r, a.id!]); setDirty(true); }} aria-label="Remove add-on"><Trash2 className="h-3.5 w-3.5" /></button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>
      {dirty && <div className="sticky bottom-4 flex justify-end"><button className="btn-primary shadow-2xl" disabled={pending} onClick={saveAll}><Save className="h-4 w-4" /> Save & publish changes</button></div>}
    </div>
  );
}
