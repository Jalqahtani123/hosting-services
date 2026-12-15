import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { PlanStudio } from "@/components/admin/plan-studio";
import { PlanFormula } from "@/components/admin/plan-formula";
import { getPlanConfig } from "@/lib/plan-config-server";

export const metadata: Metadata = { title: "Plan studio" };

export default async function PlansPage() {
  await requireAdmin();
  const [s, plans, addons, usage, planConfig] = await Promise.all([
    getSettings(),
    prisma.plan.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.planAddon.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.server.groupBy({ by: ["planId"], _count: true, where: { status: { not: "TERMINATED" } } }),
    getPlanConfig(),
  ]);
  return (
    <div className="space-y-8">
      <PlanFormula key={JSON.stringify(planConfig)} initial={planConfig} currency={s.currency} />
      <details className="group rounded-2xl border border-white/10" data-testid="legacy-plans">
        <summary className="cursor-pointer select-none px-5 py-4 text-lg font-bold text-white">Legacy fixed plans <span className="ms-2 text-sm font-normal text-zinc-500">(no longer shown on the storefront order flow)</span></summary>
        <div className="p-5 pt-0">
    <PlanStudio
      key={[...plans, ...addons].map((x) => `${x.id}:${x.updatedAt.getTime()}`).join("|")}
      currency={s.currency}
      plans={plans.map((p) => ({
        id: p.id, slug: p.slug, name: p.name, tagline: p.tagline, badge: p.badge, price: p.price, ramGb: p.ramGb, cpuCores: p.cpuCores,
        storageGb: p.storageGb, databases: p.databases, backupSlots: p.backupSlots, features: Array.isArray(p.features) ? (p.features as unknown[]).map(String) : [],
        highlight: p.highlight, active: p.active, servers: usage.find((u) => u.planId === p.id)?._count ?? 0,
      }))}
      addons={addons.map((a) => ({ id: a.id, slug: a.slug, kind: a.kind, name: a.name, description: a.description, price: a.price, active: a.active }))}
    />
          </div>
      </details>
    </div>
  );
}
