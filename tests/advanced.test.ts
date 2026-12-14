import { describe, expect, it } from "vitest";
import { analyzeLag, type LagInput } from "@/lib/lag";
import { buildCron, describeCron, shiftCronEarlier, specFromCron, type ScheduleSpec } from "@/lib/schedule-builder";
import { quoteUpgrade } from "@/lib/upgrade-quote";
import { isValidCron } from "@/lib/cron";

const base: LagInput = {
  tpsAvg: 20,
  tpsMin: 19.8,
  ramPct: 50,
  cpuPct: 40,
  cpuCores: 2,
  ramGb: 4,
  viewDistance: 10,
  simulationDistance: 8,
  maxPlayers: 20,
  players: 3,
  plugins: 5,
  software: "PAPER",
  jvmPreset: "AIKAR",
  crashes24h: 0,
  oom24h: 0,
  worldMb: 500,
};

describe("lag profiler", () => {
  it("scores a healthy server highly", () => {
    const r = analyzeLag(base);
    expect(r.score).toBeGreaterThanOrEqual(85);
    expect(r.findings.some((f) => f.severity === "bad")).toBe(false);
  });
  it("flags heavy lag, full RAM and OOM crashes", () => {
    const r = analyzeLag({ ...base, tpsAvg: 12, tpsMin: 6, ramPct: 96, oom24h: 2, crashes24h: 2 });
    expect(r.score).toBeLessThan(60);
    const titles = r.findings.map((f) => f.title).join(" | ");
    expect(titles).toMatch(/Heavy lag/);
    expect(titles).toMatch(/RAM is almost full/);
    expect(r.findings.find((f) => /RAM/.test(f.title))?.tool).toBe("billing");
  });
  it("handles an offline server without readings", () => {
    const r = analyzeLag({ ...base, tpsAvg: null, tpsMin: null, ramPct: null, cpuPct: null });
    expect(r.findings[0].title).toMatch(/No TPS/);
  });
});

describe("schedule builder", () => {
  it("builds crons", () => {
    expect(buildCron({ kind: "daily", time: "05:00" })).toBe("0 5 * * *");
    expect(buildCron({ kind: "weekly", time: "23:30", days: [5, 1, 5] })).toBe("30 23 * * 1,5");
    expect(buildCron({ kind: "every", hours: 6 })).toBe("0 */6 * * *");
    expect(buildCron({ kind: "every", hours: 1 })).toBe("0 * * * *");
    expect(() => buildCron({ kind: "weekly", time: "05:00", days: [] })).toThrow();
    expect(() => buildCron({ kind: "daily", time: "25:00" })).toThrow();
    expect(() => buildCron({ kind: "every", hours: 5 })).toThrow();
  });
  it("shifts warnings earlier across midnight and weekdays", () => {
    expect(shiftCronEarlier({ kind: "daily", time: "05:00" }, 5)).toBe("55 4 * * *");
    expect(shiftCronEarlier({ kind: "daily", time: "00:00" }, 1)).toBe("59 23 * * *");
    expect(shiftCronEarlier({ kind: "weekly", time: "00:02", days: [0, 3] }, 5)).toBe("57 23 * * 2,6");
    expect(shiftCronEarlier({ kind: "every", hours: 6 }, 5)).toBe("55 5,11,17,23 * * *");
    expect(shiftCronEarlier({ kind: "every", hours: 1 }, 10)).toBe("50 * * * *");
    for (const c of [shiftCronEarlier({ kind: "every", hours: 12 }, 15), shiftCronEarlier({ kind: "weekly", time: "00:00", days: [0] }, 30)]) expect(isValidCron(c)).toBe(true);
  });
  it("round-trips specs and describes them", () => {
    const specs: ScheduleSpec[] = [{ kind: "daily", time: "05:00" }, { kind: "weekly", time: "21:15", days: [1, 5] }, { kind: "every", hours: 4 }];
    for (const spec of specs) {
      expect(specFromCron(buildCron(spec))).toEqual(spec);
    }
    expect(specFromCron("*/5 * * * *")).toBeNull();
    expect(describeCron("0 5 * * *")).toBe("Every day at 05:00 (Qatar)");
    expect(describeCron("30 23 * * 1,5")).toBe("Mon, Fri at 23:30 (Qatar)");
    expect(describeCron("0 */6 * * *")).toBe("Every 6 hours");
  });
});

describe("prorated upgrade quote", () => {
  const pricing = { priceRamGb: 1000, priceCpuCore: 500, priceStorage10Gb: 100, priceDatabase: 0, priceBackupSlot: 0 };
  const now = new Date("2026-12-14T00:00:00Z");
  const current = { ramGb: 4, cpuCores: 2, storageGb: 20, databases: 0, backupSlots: 0, monthlyPrice: 5200, expiresAt: new Date(now.getTime() + 15 * 86_400_000) };
  it("charges half the monthly difference with 15 days left", () => {
    const q = quoteUpgrade(current, { ramGb: 6, cpuCores: 2 }, pricing, now);
    expect(q.monthlyDelta).toBe(2000);
    expect(q.charge).toBe(1000);
    expect(q.refund).toBe(0);
    expect(q.newMonthly).toBe(7200);
    expect(q.daysLeft).toBe(15);
  });
  it("credits back on a downgrade", () => {
    const q = quoteUpgrade(current, { ramGb: 4, cpuCores: 1 }, pricing, now);
    expect(q.charge).toBe(0);
    expect(q.refund).toBe(250);
    expect(q.newMonthly).toBe(4700);
  });
  it("charges nothing for an expired cycle", () => {
    const q = quoteUpgrade({ ...current, expiresAt: new Date(now.getTime() - 1000) }, { ramGb: 8, cpuCores: 2 }, pricing, now);
    expect(q.charge).toBe(0);
    expect(q.daysLeft).toBe(0);
  });
});
