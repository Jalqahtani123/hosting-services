import "server-only";
import { prisma } from "./prisma";
import { DEFAULT_PLAN_CONFIG, parsePlanConfig, type PlanConfig } from "./plan-config";

/** Loads the singleton custom-plan config, creating the default row when missing. */
export async function getPlanConfig(): Promise<PlanConfig> {
  const row = await prisma.customPlanConfig.upsert({ where: { id: "default" }, update: {}, create: { id: "default" } }).catch(() => null);
  return row ? parsePlanConfig(row) : parsePlanConfig(null) ?? DEFAULT_PLAN_CONFIG;
}
