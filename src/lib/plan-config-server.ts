import "server-only";
import { prisma } from "./prisma";
import { toStorePackage, type StorePackage } from "./packages";
import { DEFAULT_PLAN_CONFIG, parsePlanConfig, type PlanConfig } from "./plan-config";

/** Loads the singleton custom-plan config, creating the default row when missing. */
export async function getPlanConfig(): Promise<PlanConfig> {
  const row = await prisma.customPlanConfig.upsert({ where: { id: "default" }, update: {}, create: { id: "default" } }).catch(() => null);
  return row ? parsePlanConfig(row) : parsePlanConfig(null) ?? DEFAULT_PLAN_CONFIG;
}

/** Packages in display order. `includeHidden` is for the admin studio; checkout and the storefront only see visible ones. */
export async function getPackages(opts: { includeHidden?: boolean } = {}): Promise<StorePackage[]> {
  const rows = await prisma.plan.findMany({
    where: opts.includeHidden ? {} : { active: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(toStorePackage);
}
