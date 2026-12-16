import { NextResponse } from "next/server";
import { getCapacity } from "@/lib/capacity";
import { getPlanConfig } from "@/lib/plan-config-server";
import { builderBreakdown } from "@/lib/builder-limits";

export const dynamic = "force-dynamic";

export async function GET() {
  const [cap, cfg] = await Promise.all([getCapacity(), getPlanConfig()]);
  // Customer-safe: formula limits and unit rates only (no node names or provisioner details).
  const limits = builderBreakdown(cfg, cfg.minRamGb, cap.remainingRamGb);
  return NextResponse.json({
    maxSlots: cap.global.maxSlots,
    maxRamGb: cap.global.maxRamGb,
    remainingSlots: cap.remainingSlots,
    remainingRamGb: cap.remainingRamGb,
    outOfStock: cap.outOfStock,
    spotsMax: cap.spots.max,
    spotsUsed: cap.spots.used,
    spotsRemaining: cap.spots.remaining,
    builder: {
      currency: "QAR",
      pricePerGbQar: cfg.pricePerGbQar,
      ram: { min: cfg.minRamGb, max: limits.ramMax, step: cfg.ramStepGb, unitPriceQar: cfg.pricePerGbQar },
      // The base vCPU and NVMe follow RAM and are included; the max is the builder's own maximum (base + the extra cap), and extra units cost unitPriceQar.
      vcpu: { min: limits.rows[1].min, max: limits.rows[1].max, unitPriceQar: cfg.extraVcpuPriceQar, included: true },
      diskGb: { min: limits.rows[2].min, max: limits.rows[2].max, unitPriceQar: cfg.extraDiskPriceQar, included: true },
      backupSlots: { included: cfg.backupSlotsIncluded, unitPriceQar: 0 },
      dedicatedPort: { included: cfg.dedicatedPortIncluded, unitPriceQar: 0 },
    },
  });
}
