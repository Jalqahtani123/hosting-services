import { describe, expect, it, vi } from "vitest";
import { EXAMPLE_FORMULA, builderBreakdown } from "@/lib/builder-limits";

vi.mock("@/lib/capacity", () => ({
  getCapacity: vi.fn(async () => ({
    global: { maxSlots: 10, maxRamGb: 64, usedSlots: 2, usedRamGb: 12, remainingSlots: 8, remainingRamGb: 52 },
    spots: { max: 10, used: 2, remaining: 8 },
    remainingSlots: 8,
    remainingRamGb: 52,
    outOfStock: false,
    nodes: [],
  })),
}));
vi.mock("@/lib/plan-config-server", () => ({ getPlanConfig: vi.fn(async () => EXAMPLE_FORMULA) }));

import { GET } from "@/app/api/capacity/route";

describe("GET /api/capacity builder block", () => {
  it("reports the builder's own vCPU and NVMe maxima (base plus the extra cap), with the extra unit price", async () => {
    const body = (await (await GET()).json()) as {
      builder: { vcpu: { max: number; min: number; unitPriceQar: number }; diskGb: { max: number; unitPriceQar: number }; ram: { max: number } };
    };
    const expected = builderBreakdown(EXAMPLE_FORMULA, EXAMPLE_FORMULA.minRamGb, 52);
    expect(body.builder.ram.max).toBe(expected.ramMax);
    expect(body.builder.vcpu.max).toBe(expected.rows[1].max);
    expect(body.builder.diskGb.max).toBe(expected.rows[2].max);
    // The example formula offers extra vCPU and disk, so the maxima must exceed the base amounts at the top RAM.
    expect(body.builder.vcpu.max).toBeGreaterThan(builderBreakdown(EXAMPLE_FORMULA, expected.ramMax, 52).rows[1].qty);
    expect(body.builder.vcpu.unitPriceQar).toBe(EXAMPLE_FORMULA.extraVcpuPriceQar);
    expect(body.builder.diskGb.unitPriceQar).toBe(EXAMPLE_FORMULA.extraDiskPriceQar);
  });
});
