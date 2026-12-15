"use client";

import { TimeAgo } from "@/components/time-ago";
import Link from "next/link";
import { useState } from "react";
import { DndContext, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { Cpu, HardDrive, Minus, Plus, Printer, Save, Server, MemoryStick, ScrollText, UserPlus } from "lucide-react";
import { useDndSensors, SortableItem, DragHandle } from "@/components/dnd";
import { useAction } from "@/components/ui/use-action";
import { ProgressBar } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status";
import { saveAdminLayout, updateCapacity } from "@/actions/admin/core";
import { saveNode } from "@/actions/admin/ops";
import { cn } from "@/lib/utils";
import type { Gauge } from "@/lib/host-stats";
import { BillingRulesCard, type BillingRules, type WaitlistRow } from "./billing-rules";

export type Kpi = { label: string; value: string; hidden?: boolean; sub: string; tone: "brand" | "accent" | "warn" | "alert"; href?: string };

type NodeRow = {
  id: string; name: string; region: string; flag: string; publicIp: string; internalHost: string | null; provisioner: "MOCK" | "DOCKER" | "PTERODACTYL" | "CRAFTY" | "EXTERNAL";
  externalRef: string | null; maxSlots: number; maxRamGb: number; portRangeFrom: number; portRangeTo: number; status: "ONLINE" | "MAINTENANCE" | "OFFLINE";
  usedSlots: number; usedRamGb: number;
};

function Stepper({ label, value, onChange, min, max, unit, icon }: { label: string; value: number; onChange: (n: number) => void; min: number; max: number; unit?: string; icon: React.ReactNode }) {
  return (
    <div>
      <span className="label flex items-center gap-1.5">{icon}{label}</span>
      <div className="flex items-center gap-2">
        <button type="button" className="btn-ghost btn-sm" onClick={() => onChange(Math.max(min, value - 1))} aria-label={`Decrease ${label}`}><Minus className="h-3.5 w-3.5" /></button>
        <input className="input w-24 text-center font-mono text-lg font-bold" type="number" min={min} max={max} value={value} onChange={(e) => onChange(Math.max(min, Math.min(max, Number(e.target.value) || 0)))} aria-label={label} />
        <button type="button" className="btn-ghost btn-sm" onClick={() => onChange(Math.min(max, value + 1))} aria-label={`Increase ${label}`}><Plus className="h-3.5 w-3.5" /></button>
        {unit && <span className="text-sm text-zinc-400">{unit}</span>}
      </div>
      <input type="range" className="mt-2 w-full" min={min} max={Math.max(max, value)} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={`${label} slider`} />
    </div>
  );
}

const TONE_BAR: Record<Gauge["tone"], "brand" | "warn"> = { ok: "brand", warn: "warn", bad: "warn" };

function GaugeRow({ id, icon, title, g }: { id: string; icon: React.ReactNode; title: string; g: Gauge | null }) {
  return (
    <div data-testid={`gauge-${id}`}>
      <div className="mb-1 flex items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-1.5 font-medium text-zinc-200">{icon}{title}</span>
        <span className={cn("tabular-nums text-xs", g?.tone === "bad" ? "text-red-300" : g?.tone === "warn" ? "text-amber-300" : "text-zinc-400")}>{g ? `${g.percent}%` : "n/a"}</span>
      </div>
      {g ? <ProgressBar value={g.percent} max={100} tone={TONE_BAR[g.tone]} /> : <div className="h-2 rounded-full bg-white/5" />}
      <div className="mt-1 text-xs tabular-nums text-zinc-500">{g ? g.label : "Disk usage is not readable from this container"}</div>
    </div>
  );
}

/** ZimaOS host gauges (RAM / CPU load / data disk), values come from the pure helpers in lib/host-stats. */
function HostGaugesCard({ host }: { host: { ram: Gauge; cpu: Gauge; disk: Gauge | null } }) {
  return (
    <section className="card card-pad" data-testid="host-gauges">
      <h2 className="mb-3 text-lg font-bold text-white">ZimaOS host</h2>
      <div className="grid gap-5 md:grid-cols-3">
        <GaugeRow id="ram" icon={<MemoryStick className="h-3.5 w-3.5 text-brand" />} title="RAM used" g={host.ram} />
        <GaugeRow id="cpu" icon={<Cpu className="h-3.5 w-3.5 text-brand" />} title="CPU load" g={host.cpu} />
        <GaugeRow id="disk" icon={<HardDrive className="h-3.5 w-3.5 text-brand" />} title="Disk" g={host.disk} />
      </div>
    </section>
  );
}

export function CommandCenter({
  isAdmin,
  capacity,
  spots,
  currency,
  billing,
  waitlist,
  nodes,
  kpis,
  host,
  layout,
  recentUsers,
  audit,
}: {
  isAdmin: boolean;
  capacity: { maxSlots: number; maxRamGb: number; usedSlots: number; usedRamGb: number; remainingSlots: number; remainingRamGb: number };
  spots: { max: number; used: number; remaining: number };
  currency: string;
  billing: BillingRules;
  waitlist: WaitlistRow[];
  nodes: NodeRow[];
  kpis: Record<string, Kpi>;
  host: { ram: Gauge; cpu: Gauge; disk: Gauge | null };
  layout: string[];
  recentUsers: { id: string; name: string | null; email: string; createdAt: string }[];
  audit: { id: string; action: string; actor: string; createdAt: string; targetType: string | null }[];
}) {
  const sensors = useDndSensors();
  const { run, pending } = useAction();
  const [order, setOrder] = useState(layout);
  const [slots, setSlots] = useState(capacity.maxSlots);
  const [ram, setRam] = useState(capacity.maxRamGb);
  const [nodeEdits, setNodeEdits] = useState<Record<string, { maxSlots: number; maxRamGb: number }>>({});
  const dirty = slots !== capacity.maxSlots || ram !== capacity.maxRamGb;

  function onEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const next = arrayMove(order, order.indexOf(String(e.active.id)), order.indexOf(String(e.over.id)));
    setOrder(next);
    void saveAdminLayout(next);
  }

  const freeSlots = Math.max(0, slots - capacity.usedSlots);
  const freeRam = Math.max(0, ram - capacity.usedRamGb);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-white">Command center</h1>
        <p className="text-sm text-zinc-400">Live capacity control and KPIs. Drag the KPI cards to rearrange — your layout is saved per admin.</p>
        {isAdmin && <Link href="/admin/reports/monthly" data-testid="monthly-report-link" className="btn-ghost btn-sm mt-2"><Printer className="h-3.5 w-3.5" /> Printable monthly report</Link>}
      </div>

      <section className="card card-pad border-brand/30">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">Capacity control</h2>
            <p className="text-xs text-zinc-400">Global pool for the local ZimaOS host. The storefront caps RAM sliders and shows “Out of Stock” from these numbers in real time.</p>
          </div>
          {isAdmin && (
            <button className="btn-primary" disabled={!dirty || pending} onClick={() => run(() => updateCapacity(slots, ram))}>
              <Save className="h-4 w-4" /> Apply capacity
            </button>
          )}
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <Stepper label="Max server slots" value={slots} onChange={setSlots} min={0} max={500} icon={<Server className="h-3.5 w-3.5" />} />
            <div>
              <div className="mb-1 flex justify-between text-sm"><span className="text-zinc-300">{capacity.usedSlots} used</span><span className={cn("font-semibold", freeSlots ? "text-brand" : "text-red-400")}>{freeSlots} free</span></div>
              <ProgressBar value={capacity.usedSlots} max={slots || 1} />
            </div>
          </div>
          <div className="space-y-4">
            <Stepper label="Max allocatable RAM" value={ram} onChange={setRam} min={0} max={1024} unit="GB" icon={<MemoryStick className="h-3.5 w-3.5" />} />
            <div>
              <div className="mb-1 flex justify-between text-sm"><span className="text-zinc-300">{capacity.usedRamGb} GB allocated</span><span className={cn("font-semibold", freeRam ? "text-brand" : "text-red-400")}>{freeRam} GB free</span></div>
              <ProgressBar value={capacity.usedRamGb} max={ram || 1} tone="accent" />
            </div>
          </div>
        </div>
        <div className="mt-6 overflow-x-auto">
          <table className="data-table">
            <thead><tr><th>Node</th><th>Status</th><th>Slots (used / max)</th><th>RAM GB (used / max)</th>{isAdmin && <th />}</tr></thead>
            <tbody>
              {nodes.map((n) => {
                const edit = nodeEdits[n.id] ?? { maxSlots: n.maxSlots, maxRamGb: n.maxRamGb };
                const changed = edit.maxSlots !== n.maxSlots || edit.maxRamGb !== n.maxRamGb;
                return (
                  <tr key={n.id}>
                    <td><span className="mr-1">{n.flag}</span><span className="font-medium text-white">{n.name}</span><div className="text-xs text-zinc-500">{n.region} · {n.provisioner}</div></td>
                    <td><StatusBadge status={n.status} /></td>
                    <td>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm">{n.usedSlots} /</span>
                        {isAdmin ? <input className="input w-20 !py-1 font-mono" type="number" min={0} value={edit.maxSlots} onChange={(e) => setNodeEdits({ ...nodeEdits, [n.id]: { ...edit, maxSlots: Number(e.target.value) } })} aria-label={`${n.name} max slots`} /> : <span className="font-mono">{n.maxSlots}</span>}
                      </div>
                      <div className="mt-1 w-40"><ProgressBar value={n.usedSlots} max={edit.maxSlots || 1} /></div>
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm">{n.usedRamGb} /</span>
                        {isAdmin ? <input className="input w-20 !py-1 font-mono" type="number" min={0} value={edit.maxRamGb} onChange={(e) => setNodeEdits({ ...nodeEdits, [n.id]: { ...edit, maxRamGb: Number(e.target.value) } })} aria-label={`${n.name} max RAM`} /> : <span className="font-mono">{n.maxRamGb}</span>}
                      </div>
                      <div className="mt-1 w-40"><ProgressBar value={n.usedRamGb} max={edit.maxRamGb || 1} tone="accent" /></div>
                    </td>
                    {isAdmin && (
                      <td className="text-right">
                        <button
                          className="btn-ghost btn-sm"
                          disabled={!changed || pending}
                          onClick={async () => {
                            const node = {
                              id: n.id, name: n.name, region: n.region, flag: n.flag, publicIp: n.publicIp, internalHost: n.internalHost, provisioner: n.provisioner,
                              externalRef: n.externalRef, portRangeFrom: n.portRangeFrom, portRangeTo: n.portRangeTo, status: n.status,
                            };
                            const r = await run(() => saveNode({ ...node, ...edit }));
                            if (r.ok)
                              setNodeEdits((prev) => {
                                const next = { ...prev };
                                delete next[n.id];
                                return next;
                              });
                          }}
                        >
                          Save
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <BillingRulesCard isAdmin={isAdmin} currency={currency} spots={spots} rules={billing} waitlist={waitlist} />

      <DndContext sensors={sensors} onDragEnd={onEnd}>
        <SortableContext items={order} strategy={rectSortingStrategy}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {order.map((id) => {
              const k = kpis[id];
              if (!k) return null;
              return (
                <SortableItem key={id} id={id}>
                  {(h) => (
                    <div data-testid={`kpi-${id}`} className={cn("card relative h-full p-5", k.tone === "warn" && "border-amber-500/40", k.tone === "alert" && "border-red-500/50 bg-red-500/5")}>
                      <div className="flex items-start justify-between">
                        <span data-testid="kpi-label" className="text-xs font-medium uppercase tracking-wide text-zinc-400">{k.label}</span>
                        <DragHandle {...h} />
                      </div>
                      <div className={cn("mt-2 text-3xl font-black", k.tone === "brand" ? "text-brand" : k.tone === "accent" ? "text-accent" : k.tone === "alert" ? "text-red-300" : "text-amber-300")}>{k.hidden ? <span className="badge border border-white/10 bg-white/5 text-sm font-medium text-zinc-400" data-testid="kpi-hidden">Hidden by Admin</span> : k.value}</div>
                      <div className="mt-1 text-sm text-zinc-400">{k.sub}</div>
                      {k.href && <Link href={k.href} className="mt-3 inline-block text-xs text-zinc-300 hover:text-brand">Open →</Link>}
                    </div>
                  )}
                </SortableItem>
              );
            })}
          </div>
        </SortableContext>
      </DndContext>

      <HostGaugesCard host={host} />

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card card-pad">
          <h3 className="mb-3 flex items-center gap-2 font-bold text-white"><UserPlus className="h-4 w-4 text-brand" /> Recent signups</h3>
          <ul className="divide-y divide-white/5 text-sm">
            {recentUsers.map((u) => (
              <li key={u.id} className="flex justify-between py-2"><span className="text-zinc-200">{u.name ?? u.email}<span className="ml-2 text-xs text-zinc-500">{u.email}</span></span><span className="text-xs text-zinc-500"><TimeAgo date={u.createdAt} /></span></li>
            ))}
          </ul>
        </div>
        <div className="card card-pad">
          <h3 className="mb-3 flex items-center gap-2 font-bold text-white"><ScrollText className="h-4 w-4 text-accent" /> Latest audit events</h3>
          <ul className="divide-y divide-white/5 text-sm">
            {audit.map((a) => (
              <li key={a.id} className="flex justify-between gap-3 py-2"><span><span className="font-mono text-xs text-brand">{a.action}</span><span className="ml-2 text-zinc-400">by {a.actor}</span></span><span className="shrink-0 text-xs text-zinc-500"><TimeAgo date={a.createdAt} /></span></li>
            ))}
          </ul>
          {isAdmin && <Link href="/admin/audit" className="mt-3 inline-block text-xs text-zinc-300 hover:text-brand">Full audit log →</Link>}
        </div>
      </div>
    </div>
  );
}
