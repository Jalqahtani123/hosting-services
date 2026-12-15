"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { audit } from "@/lib/audit";
import { PACKAGE_MODES, SOFTWARE_KEYS, normalizeTiers, validatePlanConfig, type PlanConfig } from "@/lib/plan-config";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

const schema = z.object({
  packageMode: z.enum(PACKAGE_MODES),
  maxPlayersPerGb: z.number().int().min(1, "Players per GB must be at least 1").max(100),
  pricePerGbQar: z.number().int().min(0).max(100000),
  minRamGb: z.number().int().min(1).max(1024),
  maxRamGb: z.number().int().min(1).max(1024),
  ramStepGb: z.number().int().min(1).max(64),
  nvmeGbPerRamGb: z.number().int().min(1).max(1000),
  backupSlotsIncluded: z.number().int().min(0).max(100),
  customSubdomainPriceQar: z.number().int().min(0).max(100000),
  dedicatedPortIncluded: z.boolean(),
  vcpuTiers: z.array(z.object({ maxRam: z.number().int().min(1).max(100000), vcpu: z.number().int().min(1).max(128) })).min(1).max(12),
  allowedSoftware: z.array(z.enum(SOFTWARE_KEYS)).min(1, "Allow at least one software type"),
  workloadChips: z.array(z.object({ label: z.string().trim().min(1).max(40), labelAr: z.string().trim().max(60), ramGb: z.number().int().min(1).max(1024) })).max(8),
});

/** ADMIN only (re-checked against the database role) — saves the build-your-own plan formula & limits. */
export async function savePlanConfig(input: PlanConfig): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = schema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const v = { ...parsed.data, vcpuTiers: normalizeTiers(parsed.data.vcpuTiers) };
    const problem = validatePlanConfig(v);
    if (problem) return fail(problem);
    // A package can't need more RAM than the slider maximum (the same cap the package form enforces).
    const tooBig = await prisma.plan.findFirst({ where: { ramGb: { gt: v.maxRamGb } }, select: { name: true, ramGb: true } });
    if (tooBig) return fail(`Package “${tooBig.name}” needs ${tooBig.ramGb} GB — raise Max RAM or edit that package first`);
    const data = {
      packageMode: v.packageMode,
      maxPlayersPerGb: v.maxPlayersPerGb,
      pricePerGbQar: v.pricePerGbQar,
      minRamGb: v.minRamGb,
      maxRamGb: v.maxRamGb,
      ramStepGb: v.ramStepGb,
      nvmeGbPerRamGb: v.nvmeGbPerRamGb,
      backupSlotsIncluded: v.backupSlotsIncluded,
      customSubdomainPriceQar: v.customSubdomainPriceQar,
      dedicatedPortIncluded: v.dedicatedPortIncluded,
      vcpuTiersJson: v.vcpuTiers,
      allowedSoftwareJson: SOFTWARE_KEYS.filter((k) => v.allowedSoftware.includes(k)),
      workloadChipsJson: v.workloadChips,
    };
    await prisma.customPlanConfig.upsert({ where: { id: "default" }, update: data, create: { id: "default", ...data } });
    await audit(admin.id, "plan_config.update", { type: "plan_config", id: "default" }, { packageMode: v.packageMode, maxPlayersPerGb: v.maxPlayersPerGb, pricePerGbQar: v.pricePerGbQar, minRamGb: v.minRamGb, maxRamGb: v.maxRamGb, ramStepGb: v.ramStepGb });
    for (const p of ["/", "/order", "/deploy", "/dashboard/deploy", "/admin/plans"]) revalidatePath(p);
    return ok(undefined, "Plan formula saved");
  });
}
