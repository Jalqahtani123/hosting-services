"use client";

import { TimeAgo } from "@/components/time-ago";
import Link from "next/link";
import { useState } from "react";
import { DndContext, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { Cpu, HardDrive, Printer, MemoryStick, ScrollText, UserPlus } from "lucide-react";
import { useDndSensors, SortableItem, DragHandle } from "@/components/dnd";
import { ProgressBar } from "@/components/ui/primitives";
import { CountUp } from "@/components/ui/count-up";
import { saveAdminLayout } from "@/actions/admin/core";
import { cn } from "@/lib/utils";
import type { Gauge } from "@/lib/host-stats";
import { PageHeader } from "./kit";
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
        <span className="flex items-center gap-1.5 font-medium text-text-primary">{icon}{title}</span>
        <span className={cn("tabular-nums text-xs", g?.tone === "bad" ? "text-status-offline" : g?.tone === "warn" ? "text-status-pending" : "text-text-secondary")}>{g ? `${g.percent}%` : "n/a"}</span>
      </div>
      {g ? <ProgressBar value={g.percent} max={100} tone={TONE_BAR[g.tone]} /> : <div className="h-2 rounded-full bg-bg-elevated" />}
      <div className="mt-1 text-xs tabular-nums text-text-secondary">{g ? g.label : "Disk usage is not readable from this container"}</div>
    </div>
  );
}

/** ZimaOS host gauges (RAM / CPU load / data disk), values come from the pure helpers in lib/host-stats. */
function HostGaugesCard({ host }: { host: { ram: Gauge; cpu: Gauge; disk: Gauge | null } }) {
  return (
    <section className="card card-pad" data-testid="host-gauges">
      <h2 className="mb-4 text-sm font-semibold text-text-primary">ZimaOS host <span className="text-xs font-normal text-text-secondary">· physical hardware, not the sellable pool</span></h2>
      <div className="grid gap-5 md:grid-cols-3">
        <GaugeRow id="ram" icon={<MemoryStick className="h-3.5 w-3.5 text-accent-primary" />} title="Host memory (ZimaOS)" g={host.ram} />
        <GaugeRow id="cpu" icon={<Cpu className="h-3.5 w-3.5 text-accent-primary" />} title="CPU load" g={host.cpu} />
        <GaugeRow id="disk" icon={<HardDrive className="h-3.5 w-3.5 text-accent-primary" />} title="Disk" g={host.disk} />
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
      <PageHeader
        title="Command center"
        actions={isAdmin && <Link href="/admin/reports/monthly" data-testid="monthly-report-link" className="btn-ghost btn-sm min-h-10"><Printer className="h-3.5 w-3.5" /> Printable monthly report</Link>}
      >
        Live capacity and KPIs. Drag the KPI tiles to rearrange, your layout is saved per admin.
      </PageHeader>

      <BillingRulesCard isAdmin={isAdmin} currency={currency} spots={spots} rules={{ ...billing, maxRamGb: capacity.maxRamGb, usedRamGb: capacity.usedRamGb }} nodes={nodes} waitlist={waitlist} />

      <DndContext sensors={sensors} onDragEnd={onEnd}>
        <SortableContext items={order} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4" data-testid="kpi-grid">
            {order.map((id) => {
              const k = kpis[id];
              if (!k) return null;
              return (
                <SortableItem key={id} id={id}>
                  {(h) => (
                    <div data-testid={`kpi-${id}`} className={cn("card relative h-full min-w-0 p-3 sm:p-4", k.tone === "warn" && "border-status-pending/40", k.tone === "alert" && "border-status-offline/30")}>
                      <div className="flex items-start justify-between gap-1">
                        <span data-testid="kpi-label" className="eyebrow min-w-0 leading-tight">{k.label}</span>
                        <DragHandle {...h} />
                      </div>
                      <div className={cn("num mt-2 break-words text-xl font-semibold sm:text-2xl", k.tone === "accent" ? "text-accent-primary" : k.tone === "alert" ? "text-status-offline" : k.tone === "warn" ? "text-status-pending" : "text-text-primary")}>{k.hidden ? <span className="badge border border-border-subtle bg-bg-elevated text-sm font-medium text-text-secondary" data-testid="kpi-hidden">Hidden by Admin</span> : <CountUp id={id} value={k.value} />}</div>
                      <div className="mt-1 text-xs text-text-secondary">{k.sub}</div>
                      {k.href && <Link href={k.href} className="mt-2 inline-flex min-h-8 items-center text-xs text-text-secondary hover:text-text-primary">Open →</Link>}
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
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-text-primary"><UserPlus className="h-4 w-4 text-text-secondary" /> Recent signups</h3>
          <ul className="divide-y divide-border-subtle text-sm">
            {recentUsers.map((u) => (
              <li key={u.id} className="flex justify-between gap-3 py-2"><span className="min-w-0 truncate text-text-primary">{u.name ?? u.email}<span className="ms-2 text-xs text-text-secondary">{u.email}</span></span><span className="text-xs text-text-secondary"><TimeAgo date={u.createdAt} /></span></li>
            ))}
          </ul>
        </div>
        <div className="card card-pad">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-text-primary"><ScrollText className="h-4 w-4 text-text-secondary" /> Latest audit events</h3>
          <ul className="divide-y divide-border-subtle text-sm">
            {audit.map((a) => (
              <li key={a.id} className="flex justify-between gap-3 py-2"><span><span className="font-mono text-xs text-text-primary">{a.action}</span><span className="ml-2 text-text-secondary">by {a.actor}</span></span><span className="shrink-0 text-xs text-text-secondary"><TimeAgo date={a.createdAt} /></span></li>
            ))}
          </ul>
          {isAdmin && <Link href="/admin/audit" className="mt-3 inline-block text-xs text-text-secondary hover:text-text-primary">Full audit log →</Link>}
        </div>
      </div>
    </div>
  );
}
