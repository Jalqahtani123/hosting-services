import { describe, expect, it } from "vitest";
import { dockerJvmFlags, heapSizing, HEAP_FRACTION, withoutPreTouch } from "@/lib/jvm";

describe("heapSizing", () => {
  it("8 GB server: 1G initial, 6553M max (80%)", () => {
    expect(heapSizing(8, "server")).toMatchObject({ initMb: 1024, maxMb: 6553, init: "1G", max: "6553M" });
    expect(HEAP_FRACTION).toBeGreaterThanOrEqual(0.8);
    expect(HEAP_FRACTION).toBeLessThanOrEqual(0.85);
  });
  it("proxies start at 512M", () => {
    expect(heapSizing(2, "proxy")).toMatchObject({ init: "512M", max: "1638M" });
  });
  it("the initial heap never exceeds the maximum, even on a 1 GB plan", () => {
    expect(heapSizing(1, "server")).toMatchObject({ init: "819M", max: "819M" });
    expect(heapSizing(1, "proxy").initMb).toBe(512);
  });
});

describe("dockerJvmFlags", () => {
  it("drops AlwaysPreTouch and customer heap flags from every preset", () => {
    for (const p of ["AIKAR", "ZGC", "NONE"] as const) {
      const flags = dockerJvmFlags(p, "-XX:+AlwaysPreTouch -Xmx12G -XX:+UseStringDeduplication", 6553);
      expect(flags).not.toContain("-XX:+AlwaysPreTouch");
      expect(flags.some((f) => /^-X(ms|mx)/.test(f))).toBe(false);
      expect(flags).toContain("-XX:+UseStringDeduplication");
    }
  });
  it("keeps the rest of Aikar's G1 tuning", () => {
    const flags = dockerJvmFlags("AIKAR", null, 6553);
    expect(flags).toEqual(expect.arrayContaining(["-XX:+UseG1GC", "-XX:G1NewSizePercent=30", "-XX:InitiatingHeapOccupancyPercent=15"]));
  });
  it("switches to the large-heap variant at 12 GB", () => {
    const flags = dockerJvmFlags("AIKAR", null, 12 * 1024);
    expect(flags).toEqual(expect.arrayContaining(["-XX:G1NewSizePercent=40", "-XX:G1HeapRegionSize=16M", "-XX:G1ReservePercent=15", "-XX:InitiatingHeapOccupancyPercent=20"]));
  });
  it("withoutPreTouch only removes that flag", () => {
    expect(withoutPreTouch(["-XX:+UseZGC", "-XX:+AlwaysPreTouch"])).toEqual(["-XX:+UseZGC"]);
  });
});
