import { describe, expect, it } from "vitest";
import { computeQuote, customPrice, promoDiscount } from "@/lib/pricing";
import { formatMoney, toMinor } from "@/lib/money";

const pricing = { priceRamGb: 800, priceCpuCore: 500, priceStorage10Gb: 200, priceDatabase: 150, priceBackupSlot: 100 };

describe("pricing", () => {
  it("prices a custom configuration per resource", () => {
    // 4 GB*8 + 2 cpu*5 + ceil(30/10)*2 + 1 db*1.5 + 2 backups*1 = 32+10+6+1.5+2 = 51.5 QAR
    expect(customPrice({ ramGb: 4, cpuCores: 2, storageGb: 30, databases: 1, backupSlots: 2 }, pricing)).toBe(5150);
  });

  it("rounds storage up to the next 10 GB block", () => {
    expect(customPrice({ ramGb: 0, cpuCores: 0, storageGb: 11, databases: 0, backupSlots: 0 }, pricing)).toBe(400);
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
