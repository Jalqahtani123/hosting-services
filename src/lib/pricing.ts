/** Pure quote/promo math shared by the storefront (live preview) and checkout. Base price comes from the RAM formula in plan-config.ts. */

export type PromoLike = { type: "PERCENT" | "FIXED"; value: number; code?: string };

export type QuoteLine = { label: string; amount: number };

export type Quote = {
  lines: QuoteLine[];
  subtotal: number;
  discount: number;
  total: number;
};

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
