import { describe, expect, it } from "vitest";
import { computeCapacity, effectiveCapacity, pickNode } from "@/lib/capacity-math";

describe("capacity pool", () => {
  it("computes remaining slots and RAM", () => {
    const c = computeCapacity(10, 24, [{ ramGb: 6 }, { ramGb: 2 }, { ramGb: 2 }]);
    expect(c).toMatchObject({ usedSlots: 3, usedRamGb: 10, remainingSlots: 7, remainingRamGb: 14 });
  });

  it("never goes negative when over-allocated", () => {
    const c = computeCapacity(1, 4, [{ ramGb: 6 }, { ramGb: 2 }]);
    expect(c.remainingSlots).toBe(0);
    expect(c.remainingRamGb).toBe(0);
  });

  const node = (id: string, status: string, maxSlots: number, maxRam: number, used: number[]) => ({
    id,
    name: id,
    status,
    ...computeCapacity(maxSlots, maxRam, used.map((ramGb) => ({ ramGb }))),
  });

  it("intersects the global pool with online nodes", () => {
    const global = computeCapacity(10, 24, [{ ramGb: 4 }]);
    const eff = effectiveCapacity(global, [node("a", "ONLINE", 10, 24, [4]), node("b", "MAINTENANCE", 20, 64, [])]);
    expect(eff.remainingSlots).toBe(9);
    expect(eff.remainingRamGb).toBe(20);
    expect(eff.outOfStock).toBe(false);
  });

  it("is out of stock when slots are exhausted", () => {
    const global = computeCapacity(2, 24, [{ ramGb: 1 }, { ramGb: 1 }]);
    const eff = effectiveCapacity(global, [node("a", "ONLINE", 10, 24, [1, 1])]);
    expect(eff.remainingSlots).toBe(0);
    expect(eff.remainingRamGb).toBe(0);
    expect(eff.outOfStock).toBe(true);
  });

  it("is out of stock when no node is online", () => {
    const eff = effectiveCapacity(computeCapacity(10, 24, []), [node("a", "MAINTENANCE", 10, 24, [])]);
    expect(eff.outOfStock).toBe(true);
  });

  it("picks the online node with most free RAM that fits", () => {
    const nodes = [node("small", "ONLINE", 10, 8, [4]), node("big", "ONLINE", 10, 32, [8]), node("off", "OFFLINE", 10, 64, [])];
    expect(pickNode(nodes, 6)?.id).toBe("big");
    expect(pickNode(nodes, 30)).toBeNull();
  });
});
