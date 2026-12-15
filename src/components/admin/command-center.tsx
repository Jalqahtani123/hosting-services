"use client";

import { TimeAgo } from "@/components/time-ago";
import Link from "next/link";
import { useState } from "react";
import { DndContext, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { Cpu, HardDrive, Printer, MemoryStick, ScrollText, UserPlus } from "lucide-react";
import { useDndSensors, SortableItem, DragHandle } from "@/components/dnd";
import { ProgressBar } from "@/components/ui/primitives";
import { saveAdminLayout } from "@/actions/admin/core";
import { cn } from "@/lib/utils";
import type { Gauge } from "@/lib/host-stats";
import { BillingRulesCard, type BillingRules as BillingRulesBase, type WaitlistRow } from "./billing-rules";

type BillingRules = Omit<BillingRulesBase, "maxRamGb" | "usedRamGb">;

export type Kpi = { label: string; value: string; hidden?: boolean; sub: string; tone: "brand" | "accent" | "warn" | "alert"; href?: string };

type NodeRow = {
  id: string; name: string; region: string; flag: string; publicIp: string; internalHost: string | null; provisioner: "MOCK" | "DOCKER" | "PTERODACTYL" | "CRAFTY" | "EXTERNAL";
  externalRef: string | null; maxSlots: number; maxRamGb: number; portRangeFrom: number; portRangeTo: number; status: "ONLINE" | "MAINTENANCE" | "OFFLINE";
  usedSlots: number; usedRamGb: number;
};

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
      <h2 className="mb-3 text-lg font-bold text-white">ZimaOS host <span className="text-xs font-normal text-zinc-500">· physical hardware, not the sellable pool</span></h2>
      <div className="grid gap-5 md:grid-cols-3">
        <GaugeRow id="ram" icon={<MemoryStick className="h-3.5 w-3.5 text-brand" />} title="Host memory (ZimaOS)" g={host.ram} />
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
  const [order, setOrder] = useState(layout);

  function onEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const next = arrayMove(order, order.indexOf(String(e.active.id)), order.indexOf(String(e.over.id)));
    setOrder(next);
    void saveAdminLayout(next);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-white">Command center</h1>
        <p className="text-sm text-zinc-400">Live capacity and KPIs. Drag the KPI cards to rearrange — your layout is saved per admin.</p>
        {isAdmin && <Link href="/admin/reports/monthly" data-testid="monthly-report-link" className="btn-ghost btn-sm mt-2"><Printer className="h-3.5 w-3.5" /> Printable monthly report</Link>}
      </div>

      <BillingRulesCard isAdmin={isAdmin} currency={currency} spots={spots} rules={{ ...billing, maxRamGb: capacity.maxRamGb, usedRamGb: capacity.usedRamGb }} nodes={nodes} waitlist={waitlist} />

      <DndContext sensors={sensors} onDragEnd={onEnd}>
        <SortableContext items={order} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4" data-testid="kpi-grid">
            {order.map((id) => {
              const k = kpis[id];
              if (!k) return null;
              return (
                <SortableItem key={id} id={id}>
                  {(h) => (
                    <div data-testid={`kpi-${id}`} className={cn("card relative h-full min-w-0 p-3 sm:p-5", k.tone === "warn" && "border-amber-500/40", k.tone === "alert" && "border-red-500/50 bg-red-500/5")}>
                      <div className="flex items-start justify-between">
                        <span data-testid="kpi-label" className="min-w-0 text-[10px] font-medium uppercase leading-tight tracking-wide text-zinc-400 sm:text-xs">{k.label}</span>
                        <DragHandle {...h} />
                      </div>
                      <div className={cn("mt-1.5 break-words text-xl font-black tabular-nums sm:mt-2 sm:text-3xl", k.tone === "brand" ? "text-brand" : k.tone === "accent" ? "text-accent" : k.tone === "alert" ? "text-red-300" : "text-amber-300")}>{k.hidden ? <span className="badge border border-white/10 bg-white/5 text-sm font-medium text-zinc-400" data-testid="kpi-hidden">Hidden by Admin</span> : k.value}</div>
                      <div className="mt-1 text-xs text-zinc-400 sm:text-sm">{k.sub}</div>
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
