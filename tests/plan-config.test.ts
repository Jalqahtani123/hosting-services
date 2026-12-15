import { describe, expect, it } from "vitest";
import { DEFAULT_PLAN_CONFIG, buildOrderSpec, clampRam, monthlyPriceMinor, nvmeFor, parsePlanConfig, ramStops, validatePlanConfig, vcpuFor, workloadFor } from "@/lib/plan-config";

const cfg = DEFAULT_PLAN_CONFIG;

describe("plan config formula", () => {
  it("6 GB → 3 vCPU, 60 GB NVMe, 30 QAR", () => {
    expect(vcpuFor(6, cfg.vcpuTiers)).toBe(3);
    expect(nvmeFor(6, cfg)).toBe(60);
    expect(monthlyPriceMinor(6, cfg)).toBe(3000);
  });
  it("vCPU tier boundaries", () => {
    expect(vcpuFor(2, cfg.vcpuTiers)).toBe(2);
    expect(vcpuFor(3, cfg.vcpuTiers)).toBe(2);
    expect(vcpuFor(4, cfg.vcpuTiers)).toBe(3);
    expect(vcpuFor(7, cfg.vcpuTiers)).toBe(4);
    expect(vcpuFor(16, cfg.vcpuTiers)).toBe(6);
    expect(vcpuFor(5000, cfg.vcpuTiers)).toBe(6);
  });
  it("clamps RAM to min/max/step/pool", () => {
    expect(clampRam(0, cfg)).toBe(2);
    expect(clampRam(99, cfg)).toBe(16);
    expect(clampRam(7.4, cfg)).toBe(7);
    expect(clampRam(12, cfg, 9)).toBe(9);
    expect(clampRam(12, cfg, 1)).toBe(2);
    expect(clampRam(NaN, cfg)).toBe(2);
    const stepped = { minRamGb: 2, maxRamGb: 16, ramStepGb: 4 };
    expect(clampRam(5, stepped)).toBe(6);
    expect(clampRam(16, stepped)).toBe(14);
    expect(clampRam(16, stepped, 11)).toBe(10);
    expect(ramStops({ minRamGb: 2, maxRamGb: 6, ramStepGb: 2 })).toEqual([2, 4, 6]);
  });
  it("workload recommendations", () => {
    expect(workloadFor(4).key).toBe("small");
    expect(workloadFor(5).key).toBe("medium");
    expect(workloadFor(10).key).toBe("medium");
    expect(workloadFor(11).key).toBe("large");
    expect(workloadFor(2).en).toContain("2–8 friends");
  });
});

describe("buildOrderSpec", () => {
  it("recomputes everything from RAM only", () => {
    expect(buildOrderSpec(6, cfg)).toEqual({ ramGb: 6, cpuCores: 3, storageGb: 60, backupSlots: 3, monthlyMinor: 3000 });
    expect(buildOrderSpec(500, cfg)).toMatchObject({ ramGb: 16, cpuCores: 6, storageGb: 160, monthlyMinor: 8000 });
    expect(buildOrderSpec(-3, cfg).ramGb).toBe(2);
  });
});

describe("parsePlanConfig", () => {
  it("falls back safely on bad JSON", () => {
    const p = parsePlanConfig({ pricePerGbQar: 7, minRamGb: 4, maxRamGb: 2, vcpuTiersJson: "oops", allowedSoftwareJson: [], workloadChipsJson: [{ nope: 1 }] });
    expect(p.pricePerGbQar).toBe(7);
    expect(p.maxRamGb).toBe(4);
    expect(p.vcpuTiers).toEqual(cfg.vcpuTiers);
    expect(p.allowedSoftware).toEqual(cfg.allowedSoftware);
    expect(p.workloadChips).toEqual(cfg.workloadChips);
    expect(parsePlanConfig(null)).toEqual(cfg);
  });
  it("sorts and validates tiers / software", () => {
    const p = parsePlanConfig({ vcpuTiersJson: [{ maxRam: 8, vcpu: 4 }, { maxRam: 2, vcpu: 1 }], allowedSoftwareJson: ["FORGE", "PAPER", "NOPE"] });
    expect(p.allowedSoftware).toEqual(cfg.allowedSoftware); // invalid enum member → whole list rejected → defaults
    const q = parsePlanConfig({ vcpuTiersJson: [{ maxRam: 8, vcpu: 4 }, { maxRam: 2, vcpu: 1 }], allowedSoftwareJson: ["FORGE", "PAPER"] });
    expect(q.vcpuTiers).toEqual([{ maxRam: 2, vcpu: 1 }, { maxRam: 8, vcpu: 4 }]);
    expect(q.allowedSoftware).toEqual(["PAPER", "FORGE"]);
  });
  it("validates", () => {
    expect(validatePlanConfig(cfg)).toBeNull();
    expect(validatePlanConfig({ ...cfg, minRamGb: 20 })).toMatch(/Minimum/);
    expect(validatePlanConfig({ ...cfg, vcpuTiers: [] })).toMatch(/tier/);
  });
});
