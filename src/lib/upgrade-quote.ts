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

export type UpgradeBreakdown = {
  /** share of the 30-day cycle still to run, 0..100 */
  remainingPct: number;
  daysLeft: number;
  oldDaily: number;
  newDaily: number;
  dailyDelta: number;
  lines: { label: string; amount: number }[];
  /** positive = customer pays, negative = credited back */
  net: number;
};

/** Visual breakdown for the upgrade wizard (minor units). Pure; derived from the numbers the quote already returned. */
export function upgradeBreakdown(q: { newMonthly: number; monthlyDelta: number; daysLeft: number; charge: number; refund: number }): UpgradeBreakdown {
  const days = Math.max(0, Math.min(30, q.daysLeft));
  const oldMonthly = Math.max(0, q.newMonthly - q.monthlyDelta);
  const oldDaily = Math.round(oldMonthly / 30);
  const newDaily = Math.round(q.newMonthly / 30);
  const net = q.charge - q.refund;
  const lines = [
    { label: `Old plan · ${days} day${days === 1 ? "" : "s"} left`, amount: Math.round((oldMonthly * days) / 30) },
    { label: `New plan · ${days} day${days === 1 ? "" : "s"} left`, amount: Math.round((q.newMonthly * days) / 30) },
    { label: net >= 0 ? "Charged now (difference)" : "Credited back (difference)", amount: net },
  ];
  return { remainingPct: Math.round((days / 30) * 100), daysLeft: days, oldDaily, newDaily, dailyDelta: newDaily - oldDaily, lines, net };
}
