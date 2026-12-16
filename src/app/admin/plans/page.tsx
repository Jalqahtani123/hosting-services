import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { PlanFormula } from "@/components/admin/plan-formula";
import { PackageManager } from "@/components/admin/package-manager";
import { getPackages, getPlanConfig } from "@/lib/plan-config-server";
import { getCapacity } from "@/lib/capacity";

export const metadata: Metadata = { title: "Package & Pricing Studio" };
export const dynamic = "force-dynamic";

export default async function PlansPage() {
  await requireAdmin();
  const [s, planConfig, packages, cap] = await Promise.all([getSettings(), getPlanConfig(), getPackages({ includeHidden: true }), getCapacity()]);
  return (
    <div className="min-w-0">
      <PlanFormula key={JSON.stringify(planConfig)} initial={planConfig} currency={s.currency}>
        <PackageManager packages={packages} currency={s.currency} maxRamGb={planConfig.maxRamGb} remainingRamGb={cap.remainingRamGb} packageMode={planConfig.packageMode} />
      </PlanFormula>
    </div>
  );
}
