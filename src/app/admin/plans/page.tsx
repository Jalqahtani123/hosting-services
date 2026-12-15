import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { PlanFormula } from "@/components/admin/plan-formula";
import { getPlanConfig } from "@/lib/plan-config-server";

export const metadata: Metadata = { title: "Plan formula" };

export default async function PlansPage() {
  await requireAdmin();
  const [s, planConfig] = await Promise.all([getSettings(), getPlanConfig()]);
  return (
    <div className="min-w-0">
      <PlanFormula key={JSON.stringify(planConfig)} initial={planConfig} currency={s.currency} />
    </div>
  );
}
