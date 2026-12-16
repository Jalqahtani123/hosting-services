import { describe, expect, it } from "vitest";
import { DEFAULT_PLAN_CONFIG, monthlyPriceMinor, parsePlanConfig, validatePlanConfig, type PlanConfig } from "@/lib/plan-config";
import { DEMO_PLANS } from "@/lib/demo-mode";
import {
  EXAMPLE_BUILD,
  EXAMPLE_FORMULA,
  builderBreakdown,
  describeExampleBuild,
  parseWholeNumber,
  quoteBuilder,
  ramMaxFor,
  type BuilderQuote,
} from "@/lib/builder-limits";

const cfg = DEFAULT_PLAN_CONFIG;
/** A formula with every extra offered at the example prices. */
const open: PlanConfig = {
  ...cfg,
  extraVcpuPriceQar: 5,
  extraVcpuMax: 4,
  extraDiskPriceQar: 1,
  extraDiskMaxGb: 100,
  extraBackupPriceQar: 2,
  extraBackupsMax: 4,
  databasePriceQar: 10,
  databasesMax: 2,
  extraPlayersPriceQar: 1,
  extraPlayersMax: 40,
};
const customer = { isAdmin: false, availableRamGb: 24 };
const admin = { isAdmin: true, availableRamGb: 100 };

function ok(q: BuilderQuote) {
  if (!q.ok) throw new Error(`expected ok, got: ${q.error}`);
  return q;
}
function err(q: BuilderQuote): string {
  if (q.ok) throw new Error("expected a rejection");
  return q.error;
}

describe("min / max / step clamping", () => {
  it("clamps RAM below the minimum and at zero up to the minimum", () => {
    expect(ok(quoteBuilder(cfg, { ramGb: 1 }, customer)).spec.ramGb).toBe(2);
    expect(ok(quoteBuilder(cfg, { ramGb: 0 }, customer)).spec.ramGb).toBe(2);
    expect(ok(quoteBuilder(cfg, {}, customer)).spec.ramGb).toBe(2);
  });
  it("clamps RAM above the plan maximum and says so", () => {
    const q = ok(quoteBuilder(cfg, { ramGb: 99 }, customer));
    expect(q.spec.ramGb).toBe(16);
    expect(q.notes.join(" ")).toMatch(/RAM set to 16 GB/);
  });
  it("snaps RAM to the step grid anchored at the minimum", () => {
    const stepped = { ...cfg, ramStepGb: 4 };
    expect(ok(quoteBuilder(stepped, { ramGb: 5 }, customer)).spec.ramGb).toBe(6);
    expect(ok(quoteBuilder(stepped, { ramGb: 16 }, customer)).spec.ramGb).toBe(14);
  });
  it("clamps RAM to the free pool", () => {
    const q = ok(quoteBuilder(cfg, { ramGb: 16 }, { isAdmin: false, availableRamGb: 6 }));
    expect(q.spec.ramGb).toBe(6);
  });
  it("caps every extra at its public maximum", () => {
    const q = ok(quoteBuilder(open, { ramGb: 6, extras: { vcpu: 9, diskGb: 500, backups: 50, databases: 9, players: 900 } }, customer));
    expect(q.extras).toEqual({ vcpu: 4, diskGb: 100, ports: 0, backups: 4, databases: 2, players: 40 });
    expect(q.notes.join(" ")).toMatch(/Extra vCPU limited to 4 cores/);
  });
  it("offers nothing extra on the shipped defaults (every cap is 0)", () => {
    const q = ok(quoteBuilder(cfg, { ramGb: 6, extras: { vcpu: 2, diskGb: 40, backups: 2, databases: 1, players: 20 } }, customer));
    expect(q.extras).toEqual({ vcpu: 0, diskGb: 0, ports: 0, backups: 0, databases: 0, players: 0 });
    expect(q.monthlyMinor).toBe(3000);
  });
});

describe("rejected input never throws", () => {
  it("rejects negative values", () => {
    expect(err(quoteBuilder(cfg, { ramGb: -3 }, customer))).toMatch(/RAM can't be negative/);
    expect(err(quoteBuilder(open, { ramGb: 6, extras: { vcpu: -1 } }, customer))).toMatch(/Extra vCPU can't be negative/);
  });
  it("rejects decimals", () => {
    expect(err(quoteBuilder(cfg, { ramGb: 6.5 }, customer))).toMatch(/RAM must be a whole number/);
    expect(err(quoteBuilder(open, { ramGb: 6, extras: { diskGb: 1.5 } }, customer))).toMatch(/Extra NVMe disk must be a whole number/);
  });
  it("rejects NaN and Infinity", () => {
    expect(err(quoteBuilder(cfg, { ramGb: NaN }, customer))).toMatch(/finite number/);
    expect(err(quoteBuilder(cfg, { ramGb: Infinity }, customer))).toMatch(/finite number/);
    expect(err(quoteBuilder(cfg, { ramGb: -Infinity }, customer))).toMatch(/finite number/);
    expect(err(quoteBuilder(open, { ramGb: 6, extras: { players: NaN } }, customer))).toMatch(/finite number/);
  });
  it("rejects non-numeric strings, including numeric strings", () => {
    expect(err(quoteBuilder(cfg, { ramGb: "abc" }, customer))).toMatch(/RAM must be a number/);
    expect(err(quoteBuilder(cfg, { ramGb: "6" }, customer))).toMatch(/RAM must be a number/);
    expect(err(quoteBuilder(open, { ramGb: 6, extras: { vcpu: "2 cores" } }, customer))).toMatch(/must be a number/);
  });
  it("rejects a malformed extras list", () => {
    expect(err(quoteBuilder(cfg, { ramGb: 6, extras: "vcpu=2" }, customer))).toMatch(/list of quantities/);
    expect(err(quoteBuilder(cfg, { ramGb: 6, extras: [1, 2] }, customer))).toMatch(/list of quantities/);
  });
  it("parseWholeNumber treats missing values as 0 and accepts whole non-negative numbers", () => {
    expect(parseWholeNumber("X", undefined)).toEqual({ ok: true, value: 0 });
    expect(parseWholeNumber("X", null)).toEqual({ ok: true, value: 0 });
    expect(parseWholeNumber("X", 0)).toEqual({ ok: true, value: 0 });
    expect(parseWholeNumber("X", 7)).toEqual({ ok: true, value: 7 });
    expect(parseWholeNumber("X", 7.1).ok).toBe(false);
  });
});

describe("admin bypass versus customer caps", () => {
  it("lets an admin go above the public RAM maximum, up to adminMaxRamGb", () => {
    const withAdminRam = { ...cfg, adminMaxRamGb: 24 };
    expect(ok(quoteBuilder(withAdminRam, { ramGb: 30 }, admin)).spec.ramGb).toBe(24);
    expect(ok(quoteBuilder(withAdminRam, { ramGb: 30 }, customer)).spec.ramGb).toBe(16);
    expect(ramMaxFor(withAdminRam, admin)).toBe(24);
    expect(ramMaxFor(withAdminRam, customer)).toBe(16);
  });
  it("multiplies the extra caps for admins only", () => {
    const multiplied = { ...open, adminCapMultiplier: 3 };
    const asAdmin = ok(quoteBuilder(multiplied, { ramGb: 6, extras: { vcpu: 20, players: 500 } }, admin));
    expect(asAdmin.extras.vcpu).toBe(12);
    expect(asAdmin.extras.players).toBe(120);
    const asCustomer = ok(quoteBuilder(multiplied, { ramGb: 6, extras: { vcpu: 20, players: 500 } }, customer));
    expect(asCustomer.extras.vcpu).toBe(4);
    expect(asCustomer.extras.players).toBe(40);
  });
  it("keeps admins on the node's free RAM unless the override flag is set", () => {
    const poolAdmin = { isAdmin: true, availableRamGb: 4 };
    expect(ok(quoteBuilder({ ...cfg, adminMaxRamGb: 24 }, { ramGb: 12 }, poolAdmin)).spec.ramGb).toBe(4);
    const overridden = { ...cfg, adminMaxRamGb: 24, adminOverrideNodeCapacity: true };
    expect(ok(quoteBuilder(overridden, { ramGb: 12 }, poolAdmin)).spec.ramGb).toBe(12);
    // The override never lifts the public customer's pool limit.
    expect(ok(quoteBuilder(overridden, { ramGb: 12 }, { isAdmin: false, availableRamGb: 4 })).spec.ramGb).toBe(4);
  });
});

describe("node capacity cap", () => {
  it("caps the breakdown at the RAM the node can still sell and explains it", () => {
    const b = builderBreakdown(cfg, 16, 6);
    expect(b.ramMax).toBe(6);
    expect(b.rows[0].atCap).toBe(true);
    expect(b.rows[0].capReason).toMatch(/Node capacity/);
  });
  it("never drops RAM below the minimum even when the pool is empty", () => {
    expect(ok(quoteBuilder(cfg, { ramGb: 8 }, { isAdmin: false, availableRamGb: 1 })).spec.ramGb).toBe(2);
  });
});

describe("price math", () => {
  it("prices RAM only on the defaults: 6 GB is 30 QAR", () => {
    const q = ok(quoteBuilder(cfg, { ramGb: 6 }, customer));
    expect(q.monthlyMinor).toBe(3000);
    expect(q.spec).toEqual({ ramGb: 6, cpuCores: 3, storageGb: 60, maxPlayers: 60, backupSlots: 3, databases: 1, dedicatedPorts: 1 });
  });
  it("prices each extra at its unit rate in minor units", () => {
    // 6 GB RAM 30 QAR + 2 vCPU × 5 + 40 GB × 1 + 2 backups × 2 + 1 database × 10 + 20 players × 1 = 114 QAR
    const q = ok(quoteBuilder(open, { ramGb: 6, extras: { vcpu: 2, diskGb: 40, backups: 2, databases: 1, players: 20 } }, customer));
    expect(q.lines.map((l) => [l.label, l.amount])).toEqual([
      ["6 GB RAM", 3000],
      ["Extra vCPU × 2", 1000],
      ["Extra NVMe disk × 40", 4000],
      ["Extra backup slots × 2", 400],
      ["Extra databases × 1", 1000],
      ["Extra player slots × 20", 2000],
    ]);
    expect(q.monthlyMinor).toBe(11400);
    expect(q.spec).toMatchObject({ cpuCores: 5, storageGb: 100, maxPlayers: 80, backupSlots: 5, databases: 2 });
    expect(Number.isInteger(q.monthlyMinor)).toBe(true);
  });
  it("treats a zero-price extra as included with no charge", () => {
    const free = { ...open, extraVcpuPriceQar: 0 };
    const q = ok(quoteBuilder(free, { ramGb: 6, extras: { vcpu: 2 } }, customer));
    expect(q.spec.cpuCores).toBe(5);
    expect(q.monthlyMinor).toBe(3000);
  });
  it("breakdown and quote agree on the monthly total", () => {
    const extras = { vcpu: 2, diskGb: 40, backups: 2, databases: 1, players: 20 };
    const q = ok(quoteBuilder(open, { ramGb: 6, extras }, customer));
    const b = builderBreakdown(open, 6, 24, { extras });
    expect(b.monthlyMinor).toBe(q.monthlyMinor);
    expect(b.rows.find((r) => r.id === "vcpu")).toMatchObject({ qty: 5, extraQty: 2, extraMax: 4, unitPrice: 500, subtotal: 1000 });
  });
  it("marks an extra at its cap and shows the badge text", () => {
    const b = builderBreakdown(open, 6, 24, { extras: { vcpu: 4 } });
    const vcpu = b.rows.find((r) => r.id === "vcpu")!;
    expect(vcpu.atCap).toBe(true);
    expect(vcpu.capReason).toMatch(/Max reached: 4 cores/);
  });
});

describe("Beginner tier", () => {
  const beginner = DEMO_PLANS.find((p) => p.slug === "demo-beginner")!;
  it("is the first demo tier, with the agreed specs", () => {
    expect(DEMO_PLANS[0]).toBe(beginner);
    expect(beginner).toMatchObject({ name: "Beginner", ramGb: 2, cpuCores: 2, maxPlayers: 20, storageGb: 10, backupSlots: 1, databases: 0 });
  });
  it("costs 10 QAR a month, the same as the formula's 2 GB rate", () => {
    expect(beginner.price).toBe(1000);
    expect(monthlyPriceMinor(2, cfg)).toBe(beginner.price);
  });
  it("matches the custom builder at 2 GB for vCPU and players", () => {
    const q = ok(quoteBuilder(cfg, { ramGb: 2 }, customer));
    expect(q.spec.cpuCores).toBe(beginner.cpuCores);
    expect(q.spec.maxPlayers).toBe(beginner.maxPlayers);
    expect(q.monthlyMinor).toBe(beginner.price);
  });
});

describe("documented example build", () => {
  const ex = describeExampleBuild();
  it("has exact specs", () => {
    expect(ex.specLines).toEqual([
      "RAM 6 GB",
      "vCPU 5 cores",
      "NVMe disk 100 GB",
      "Player slots 80",
      "Backup slots 5",
      "Databases 2",
      "Dedicated ports 1",
    ]);
  });
  it("has exact caps", () => {
    expect(ex.capLines).toEqual([
      "Extra vCPU max 4 cores",
      "Extra NVMe max 100 GB",
      "Extra backup slots max 4",
      "Extra databases max 2",
      "Extra player slots max 40",
      "Extra ports max 0",
    ]);
  });
  it("costs exactly 114 QAR a month, line by line", () => {
    expect(ex.totalQar).toBe(114);
    expect(ex.costLines).toEqual([
      "6 GB RAM: 30.00 QAR",
      "Extra vCPU × 2: 10.00 QAR",
      "Extra NVMe disk × 40: 40.00 QAR",
      "Extra backup slots × 2: 4.00 QAR",
      "Extra databases × 1: 10.00 QAR",
      "Extra player slots × 20: 20.00 QAR",
    ]);
  });
  it("is a valid formula and costs only RAM on the shipped defaults", () => {
    expect(validatePlanConfig(EXAMPLE_FORMULA)).toBeNull();
    expect(EXAMPLE_BUILD.ramGb).toBe(6);
    const onDefaults = ok(quoteBuilder(cfg, { ramGb: EXAMPLE_BUILD.ramGb, extras: EXAMPLE_BUILD.extras }, { availableRamGb: 16 }));
    expect(onDefaults.monthlyMinor).toBe(3000);
  });
});

describe("formula validation and parsing for the new fields", () => {
  it("accepts the defaults and the example formula", () => {
    expect(validatePlanConfig(cfg)).toBeNull();
    expect(validatePlanConfig(open)).toBeNull();
  });
  it("rejects a port cap above zero (ports cannot be provisioned yet)", () => {
    expect(validatePlanConfig({ ...cfg, extraPortsMax: 1 })).toMatch(/Extra ports/);
  });
  it("rejects a bad admin RAM ceiling and multiplier", () => {
    expect(validatePlanConfig({ ...cfg, adminMaxRamGb: 8 })).toMatch(/Admin max RAM/);
    expect(validatePlanConfig({ ...cfg, adminMaxRamGb: 24 })).toBeNull();
    expect(validatePlanConfig({ ...cfg, adminCapMultiplier: 0 })).toMatch(/multiplier/);
    expect(validatePlanConfig({ ...cfg, adminCapMultiplier: 11 })).toMatch(/multiplier/);
  });
  it("rejects negative or fractional prices and caps", () => {
    expect(validatePlanConfig({ ...cfg, extraDiskPriceQar: -1 })).toMatch(/Extra disk price/);
    expect(validatePlanConfig({ ...cfg, extraVcpuPriceQar: 1.5 })).toMatch(/Extra vCPU price/);
    expect(validatePlanConfig({ ...cfg, extraPlayersMax: -2 })).toMatch(/Extra caps/);
  });
  it("falls back to safe values for bad stored fields", () => {
    const p = parsePlanConfig({ extraVcpuPriceQar: "x", adminCapMultiplier: 0, databasesIncluded: 2, adminOverrideNodeCapacity: true } as never);
    expect(p.extraVcpuPriceQar).toBe(0);
    expect(p.adminCapMultiplier).toBe(1);
    expect(p.databasesIncluded).toBe(2);
    expect(p.adminOverrideNodeCapacity).toBe(true);
  });
});
