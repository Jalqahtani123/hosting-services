import { describe, expect, it } from "vitest";
import { computeQuote, promoDiscount } from "@/lib/pricing";
import { formatMoney, toMinor } from "@/lib/money";
import { DEFAULT_PLAN_CONFIG, monthlyPriceMinor } from "@/lib/plan-config";

describe("pricing", () => {
  it("prices a build as RAM x per-GB rate (5 QAR/GB default)", () => {
    expect(monthlyPriceMinor(4, DEFAULT_PLAN_CONFIG)).toBe(2000);
    expect(monthlyPriceMinor(8, { pricePerGbQar: 7 })).toBe(5600);
  });

  it("applies percentage and fixed promos, never below zero", () => {
    expect(promoDiscount(4500, { type: "PERCENT", value: 20 })).toBe(900);
    expect(promoDiscount(4500, { type: "FIXED", value: 1000 })).toBe(1000);
    expect(promoDiscount(500, { type: "FIXED", value: 1000 })).toBe(500);
    expect(promoDiscount(4500, { type: "PERCENT", value: 150 })).toBe(4500);
  });

  it("builds a quote with add-ons (subdomain 3 QAR) and promo", () => {
    const q = computeQuote({ label: "Survival", amount: 4500 }, [{ label: "Custom Subdomain", amount: 300 }], { type: "PERCENT", value: 20 });
    expect(q.subtotal).toBe(4800);
    expect(q.discount).toBe(960);
    expect(q.total).toBe(3840);
  });

  it("formats QAR / USD / EUR amounts", () => {
    expect(formatMoney(4500, "QAR")).toBe("45 QAR");
    expect(formatMoney(4550, "QAR")).toBe("45.50 QAR");
    expect(formatMoney(1999, "USD")).toBe("$19.99");
    expect(formatMoney(100000, "EUR")).toBe("€1,000");
    expect(toMinor(12.345)).toBe(1235);
  });
});
