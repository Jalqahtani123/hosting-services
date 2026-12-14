import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { PlanStudio } from "@/components/admin/plan-studio";

export const metadata: Metadata = { title: "Plan studio" };

export default async function PlansPage() {
  await requireAdmin();
  const [s, plans, addons, usage] = await Promise.all([
    getSettings(),
    prisma.plan.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.planAddon.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.server.groupBy({ by: ["planId"], _count: true, where: { status: { not: "TERMINATED" } } }),
  ]);
  return (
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
  );
}
