import { describe, expect, it } from "vitest";
import { DEFAULT_PLAN_CONFIG, type PlanConfig } from "@/lib/plan-config";
import { EXAMPLE_FORMULA, builderBreakdown, extraCaps, quoteBuilder, type BuilderQuote } from "@/lib/builder-limits";

const cfg = DEFAULT_PLAN_CONFIG;
const customer = { isAdmin: false, availableRamGb: 64 };
const admin = { isAdmin: true, availableRamGb: 64 };

function quote(q: BuilderQuote) {
  if (!q.ok) throw new Error(`expected ok, got ${q.error}`);
  return q;
}

describe("client tampering is ignored", () => {
  it("unknown keys such as a client price or spec never change the quote", () => {
    const honest = quote(quoteBuilder(EXAMPLE_FORMULA, { ramGb: 6, extras: { vcpu: 1 } }, customer));
    const tampered = quote(
      quoteBuilder(
        EXAMPLE_FORMULA,
        { ramGb: 6, extras: { vcpu: 1, price: 0, monthlyMinor: 1, total: 0 }, monthlyMinor: 1, spec: { ramGb: 999 } } as never,
        customer,
      ),
    );
    expect(tampered.monthlyMinor).toBe(honest.monthlyMinor);
    expect(tampered.spec).toEqual(honest.spec);
  });

  it("a request that is not an object at all is rejected with a message, never thrown", () => {
    for (const req of [null, undefined, "6", 6] as unknown[]) {
      expect(quoteBuilder(cfg, req as never, customer).ok).toBe(false);
    }
    expect(quoteBuilder(cfg, { ramGb: 6, extras: [1] as never }, customer).ok).toBe(false);
  });
});

describe("junk and extreme quantities", () => {
  it("treats null and undefined extras as zero", () => {
    const q = quote(quoteBuilder(EXAMPLE_FORMULA, { ramGb: 4, extras: { vcpu: null, diskGb: undefined } as never }, customer));
    expect(q.extras.vcpu).toBe(0);
    expect(q.extras.diskGb).toBe(0);
  });

  it.each([true, false, [1], { n: 1 }, "1", Number.NaN, Number.POSITIVE_INFINITY, -1, 0.5])("rejects extra value %p with a message", (bad) => {
    const q = quoteBuilder(EXAMPLE_FORMULA, { ramGb: 4, extras: { vcpu: bad } as never }, customer);
    expect(q.ok).toBe(false);
    if (!q.ok) expect(q.error.length).toBeGreaterThan(0);
  });

  it("caps an enormous extra at the public maximum, never overflows into the price", () => {
    const q = quote(quoteBuilder(EXAMPLE_FORMULA, { ramGb: 4, extras: { diskGb: 1e300, vcpu: Number.MAX_SAFE_INTEGER } }, customer));
    expect(q.extras.diskGb).toBe(extraCaps(EXAMPLE_FORMULA).diskGb);
    expect(q.extras.vcpu).toBe(extraCaps(EXAMPLE_FORMULA).vcpu);
    expect(Number.isSafeInteger(q.monthlyMinor)).toBe(true);
  });

  it("clamps an absurd RAM request to the top of the plan, and reports it", () => {
    const q = quote(quoteBuilder(cfg, { ramGb: 1e15 }, customer));
    expect(q.spec.ramGb).toBe(cfg.maxRamGb);
    expect(q.notes.some((n) => n.includes(`RAM set to ${cfg.maxRamGb} GB`))).toBe(true);
  });

  it("missing RAM is the minimum, not zero or NaN", () => {
    const q = quote(quoteBuilder(cfg, {}, customer));
    expect(q.spec.ramGb).toBe(cfg.minRamGb);
    expect(Number.isFinite(q.monthlyMinor)).toBe(true);
  });

  it("negative zero is treated as zero", () => {
    expect(quote(quoteBuilder(EXAMPLE_FORMULA, { ramGb: -0, extras: { vcpu: -0 } }, customer)).extras.vcpu).toBe(0);
  });
});

describe("admin versus customer caps", () => {
  it("admins get exactly the multiplied caps, customers the public caps", () => {
    const f: PlanConfig = { ...EXAMPLE_FORMULA, adminCapMultiplier: 10 };
    expect(extraCaps(f, false).vcpu).toBe(4);
    expect(extraCaps(f, true).vcpu).toBe(40);
    const q = quote(quoteBuilder(f, { ramGb: 4, extras: { vcpu: 1000 } }, admin));
    expect(q.extras.vcpu).toBe(40);
  });

  it("a zero cap stays zero for admins too (the multiplier cannot unlock an unoffered extra)", () => {
    const f: PlanConfig = { ...cfg, adminCapMultiplier: 10 };
    expect(quote(quoteBuilder(f, { ramGb: 4, extras: { vcpu: 5 } }, admin)).extras.vcpu).toBe(0);
  });

  it("an admin RAM ceiling of 0 keeps the public maximum", () => {
    const q = quote(quoteBuilder({ ...cfg, adminMaxRamGb: 0 }, { ramGb: 1000 }, admin));
    expect(q.spec.ramGb).toBe(cfg.maxRamGb);
  });
});

describe("node capacity edge values", () => {
  it("an out-of-range free-RAM figure never produces 'NaN GB' in the badge", () => {
    for (const free of [Number.NaN, Number.NEGATIVE_INFINITY, -4]) {
      const b = builderBreakdown(cfg, 16, free);
      const reason = b.ramCapReason ?? "";
      expect(reason).not.toMatch(/NaN|Infinity/);
    }
  });

  it("a zero pool still returns the minimum RAM (the caller must refuse the order)", () => {
    const q = quote(quoteBuilder(cfg, { ramGb: 8 }, { isAdmin: false, availableRamGb: 0 }));
    expect(q.spec.ramGb).toBe(cfg.minRamGb);
  });
});

describe("breakdown never shows NaN or Infinity", () => {
  it.each([
    [Number.NaN],
    [Number.POSITIVE_INFINITY],
    [-5],
    [0],
  ])("extras value %p renders finite numbers", (v) => {
    const b = builderBreakdown(EXAMPLE_FORMULA, 6, 64, { extras: { vcpu: v, diskGb: v, backups: v, players: v, databases: v, ports: v } });
    for (const r of b.rows) {
      expect(Number.isFinite(r.qty)).toBe(true);
      expect(Number.isFinite(r.subtotal)).toBe(true);
      expect(Number.isFinite(r.extraQty)).toBe(true);
    }
    expect(Number.isFinite(b.monthlyMinor)).toBe(true);
  });
});

describe("money is always whole minor units", () => {
  it("every quote total is an integer, across a grid of builds", () => {
    for (let ram = 0; ram <= 40; ram += 1) {
      for (const v of [0, 1, 3, 9999]) {
        const q = quote(quoteBuilder(EXAMPLE_FORMULA, { ramGb: ram, extras: { vcpu: v, diskGb: v, backups: v, databases: v, players: v } }, admin));
        expect(Number.isInteger(q.monthlyMinor)).toBe(true);
        for (const l of q.lines) expect(Number.isInteger(l.amount)).toBe(true);
      }
    }
  });

  it("the line items always add up to the monthly total", () => {
    const q = quote(quoteBuilder(EXAMPLE_FORMULA, { ramGb: 12, extras: { vcpu: 2, diskGb: 40, backups: 2, databases: 1, players: 20 } }, customer));
    expect(q.lines.reduce((a, l) => a + l.amount, 0)).toBe(q.monthlyMinor);
  });
});
