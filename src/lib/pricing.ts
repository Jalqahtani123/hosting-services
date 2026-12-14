/** Pure pricing logic shared by the storefront (live preview) and checkout (authoritative). */

export type ResourceSpec = {
  ramGb: number;
  cpuCores: number;
  storageGb: number;
  databases: number;
  backupSlots: number;
};

export type PricingSettings = {
  priceRamGb: number;
  priceCpuCore: number;
  priceStorage10Gb: number;
  priceDatabase: number;
  priceBackupSlot: number;
};

export type PromoLike = { type: "PERCENT" | "FIXED"; value: number; code?: string };

export type QuoteLine = { label: string; amount: number };

export type Quote = {
  lines: QuoteLine[];
  subtotal: number;
  discount: number;
  total: number;
};

export function customPrice(spec: ResourceSpec, p: PricingSettings): number {
  return (
    Math.max(0, spec.ramGb) * p.priceRamGb +
    Math.max(0, spec.cpuCores) * p.priceCpuCore +
    Math.ceil(Math.max(0, spec.storageGb) / 10) * p.priceStorage10Gb +
    Math.max(0, spec.databases) * p.priceDatabase +
    Math.max(0, spec.backupSlots) * p.priceBackupSlot
  );
}

export function promoDiscount(subtotal: number, promo: PromoLike | null | undefined): number {
  if (!promo || subtotal <= 0) return 0;
  if (promo.type === "PERCENT") {
    const pct = Math.min(100, Math.max(0, promo.value));
    return Math.round((subtotal * pct) / 100);
  }
  return Math.min(subtotal, Math.max(0, promo.value));
}

export function computeQuote(base: QuoteLine, addons: QuoteLine[], promo?: PromoLike | null): Quote {
  const lines = [base, ...addons];
  const subtotal = lines.reduce((sum, l) => sum + l.amount, 0);
  const discount = promoDiscount(subtotal, promo);
  return { lines, subtotal, discount, total: Math.max(0, subtotal - discount) };
}
