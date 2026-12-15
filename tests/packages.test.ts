import { describe, expect, it } from "vitest";
import { DEFAULT_PLAN_CONFIG, type PlanConfig } from "@/lib/plan-config";
import { maxPlayersForRam, minorToQar, packageSoldOut, packageSpec, qarToMinor, resolveOrderSpec, sliderSpec, upgradedSpec, validatePackageInput, type StorePackage } from "@/lib/packages";
import { orderAvailability } from "@/lib/order-availability";

const pkg = (o: Partial<StorePackage> = {}): StorePackage => ({ id: "p1", name: "Starter", nameAr: "", description: "", priceMinor: 2450, ramGb: 4, vcpu: 3, maxPlayers: 40, storageGb: 50, sortOrder: 0, visible: true, ...o });
const cfg = (o: Partial<PlanConfig> = {}): PlanConfig => ({ ...DEFAULT_PLAN_CONFIG, ...o });
const valid = { name: "Starter", nameAr: "", description: "", priceQar: 24.5, ramGb: 4, vcpu: 3, maxPlayers: 40, storageGb: 50 };

describe("package validation", () => {
  it("accepts a valid package", () => expect(validatePackageInput(valid, 16)).toBeNull());
  it("caps vCPU 1–32", () => {
    expect(validatePackageInput({ ...valid, vcpu: 0 }, 16)).toMatch(/vCPU/);
    expect(validatePackageInput({ ...valid, vcpu: 33 }, 16)).toMatch(/vCPU/);
    expect(validatePackageInput({ ...valid, vcpu: 32 }, 16)).toBeNull();
  });
  it("caps players 1–1000", () => {
    expect(validatePackageInput({ ...valid, maxPlayers: 0 }, 16)).toMatch(/players/);
    expect(validatePackageInput({ ...valid, maxPlayers: 1001 }, 16)).toMatch(/players/);
    expect(validatePackageInput({ ...valid, maxPlayers: 1000 }, 16)).toBeNull();
  });
  it("caps RAM at the admin's maxRamGb", () => {
    expect(validatePackageInput({ ...valid, ramGb: 17 }, 16)).toMatch(/16 GB/);
    expect(validatePackageInput({ ...valid, ramGb: 16 }, 16)).toBeNull();
    expect(validatePackageInput({ ...valid, ramGb: 32 }, 32)).toBeNull();
  });
  it("rejects blanks, NaN, negatives and sub-cent prices", () => {
    expect(validatePackageInput({ ...valid, name: "  " }, 16)).toMatch(/Name/);
    expect(validatePackageInput({ ...valid, priceQar: Number.NaN }, 16)).not.toBeNull();
    expect(validatePackageInput({ ...valid, priceQar: -1 }, 16)).toMatch(/negative/);
    expect(validatePackageInput({ ...valid, priceQar: 1.234 }, 16)).toMatch(/2 decimals/);
    expect(validatePackageInput({ ...valid, storageGb: 0 }, 16)).toMatch(/Storage/);
  });
});

describe("money conversion", () => {
  it("stores QAR decimals as integer minor units", () => {
    expect(qarToMinor(24.5)).toBe(2450);
    expect(qarToMinor(0.29)).toBe(29);
    expect(qarToMinor(1.005)).toBe(101);
    expect(minorToQar(2450)).toBe(24.5);
  });
});

describe("spec / price computation", () => {
  it("a package supplies price, RAM, vCPU, players and storage", () => {
    expect(packageSpec(pkg(), cfg())).toMatchObject({ source: "package", packageId: "p1", ramGb: 4, cpuCores: 3, maxPlayers: 40, storageGb: 50, monthlyMinor: 2450 });
  });
  it("the slider derives vCPU / NVMe / players from the formula", () => {
    expect(sliderSpec(6, cfg())).toMatchObject({ source: "slider", packageId: null, ramGb: 6, cpuCores: 3, storageGb: 60, maxPlayers: 60, monthlyMinor: 3000 });
    expect(maxPlayersForRam(6, cfg({ maxPlayersPerGb: 5 }))).toBe(30);
    expect(maxPlayersForRam(100, cfg({ maxPlayersPerGb: 100 }))).toBe(1000);
  });
  it("resolveOrderSpec ignores client prices and follows the mode", () => {
    const list = [pkg(), pkg({ id: "hidden", visible: false })];
    const both = cfg({ packageMode: "PACKAGES_AND_SLIDER" });
    expect(resolveOrderSpec({ packageId: "p1", ramGb: 99 }, list, both)).toMatchObject({ ok: true, spec: { ramGb: 4, monthlyMinor: 2450 } });
    expect(resolveOrderSpec({ packageId: "hidden", ramGb: 4 }, list, both)).toMatchObject({ ok: false });
    expect(resolveOrderSpec({ packageId: "nope", ramGb: 4 }, list, both)).toMatchObject({ ok: false });
    expect(resolveOrderSpec({ ramGb: 6 }, list, both)).toMatchObject({ ok: true, spec: { source: "slider", monthlyMinor: 3000 } });
    expect(resolveOrderSpec({ packageId: "p1", ramGb: 4 }, list, cfg({ packageMode: "SLIDER_ONLY" }))).toMatchObject({ ok: false });
    expect(resolveOrderSpec({ ramGb: 6 }, list, cfg({ packageMode: "PACKAGES_ONLY" }))).toMatchObject({ ok: false });
    expect(resolveOrderSpec({ ramGb: Number.NaN }, list, cfg())).toMatchObject({ ok: false });
  });
  it("package servers keep their vCPU / players when growing and shrink toward the rule when downgrading", () => {
    const c = cfg();
    const cur = { ramGb: 4, cpuCores: 6, maxPlayers: 100, fromPackage: true };
    expect(upgradedSpec(cur, 8, c, 4)).toEqual({ cpuCores: 6, maxPlayers: 100 });
    expect(upgradedSpec(cur, 16, c, 6)).toEqual({ cpuCores: 6, maxPlayers: 160 });
    expect(upgradedSpec(cur, 2, c, 2)).toEqual({ cpuCores: 2, maxPlayers: 20 });
    expect(upgradedSpec({ ...cur, fromPackage: false }, 8, c, 4)).toEqual({ cpuCores: 4, maxPlayers: 80 });
  });
  it("a package is sold out when the pool has less free RAM than it needs", () => {
    expect(packageSoldOut(pkg({ ramGb: 8 }), 6)).toBe(true);
    expect(packageSoldOut(pkg({ ramGb: 8 }), 8)).toBe(false);
  });
});

describe("order availability (capacity decision)", () => {
  const open = { remainingSlots: 3, remainingRamGb: 12, spotsRemaining: 3, minOrderRamGb: 2 };
  it("is open with slots and RAM", () => expect(orderAvailability(open)).toEqual({ state: "open" }));
  it("waitlists at 0 free slots", () => expect(orderAvailability({ ...open, remainingSlots: 0 })).toEqual({ state: "waitlist", reason: "slots" }));
  it("waitlists at 0 free RAM", () => expect(orderAvailability({ ...open, remainingRamGb: 0 })).toEqual({ state: "waitlist", reason: "ram" }));
  it("waitlists when the cheapest option no longer fits", () => expect(orderAvailability({ ...open, remainingRamGb: 3, minOrderRamGb: 4 })).toEqual({ state: "waitlist", reason: "ram" }));
  it("waitlists at 0 customer spots", () => expect(orderAvailability({ ...open, spotsRemaining: 0 })).toEqual({ state: "waitlist", reason: "spots" }));
  it("ignores spots when unknown", () => expect(orderAvailability({ remainingSlots: 1, remainingRamGb: 1 })).toEqual({ state: "open" }));
});
