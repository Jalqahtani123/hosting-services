import { customPrice, type PricingSettings } from "./pricing";

/** Prorated plan change: pay (or get back) the price difference for the days left in this month. Pure. */
export function quoteUpgrade(
  current: { ramGb: number; cpuCores: number; storageGb: number; databases: number; backupSlots: number; monthlyPrice: number; expiresAt: Date | null },
  next: { ramGb: number; cpuCores: number },
  pricing: PricingSettings,
  now = new Date(),
) {
  const before = customPrice(current, pricing);
  const after = customPrice({ ...current, ...next }, pricing);
  const monthlyDelta = after - before;
  const msLeft = current.expiresAt ? Math.max(0, current.expiresAt.getTime() - now.getTime()) : 0;
  const fraction = Math.min(1, msLeft / (30 * 86_400_000));
  const prorated = Math.round(monthlyDelta * fraction);
  return {
    monthlyDelta,
    newMonthly: Math.max(0, current.monthlyPrice + monthlyDelta),
    daysLeft: Math.round(msLeft / 86_400_000),
    charge: Math.max(0, prorated),
    refund: Math.max(0, -prorated),
  };
}
