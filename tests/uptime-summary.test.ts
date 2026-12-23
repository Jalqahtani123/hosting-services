import { describe, expect, it } from "vitest";
import { summarizeUptime, UPTIME_MIN_DAYS, type UptimeRow } from "@/lib/uptime-summary";

const D = 86_400_000;
const TODAY = new Date(Date.UTC(2026, 5, 30));
const at = (ago: number) => new Date(TODAY.getTime() - ago * D);
/** n contiguous sampled days ending today */
const days = (n: number, up = 1440, total = 1440): UptimeRow[] => Array.from({ length: n }, (_, i) => ({ day: at(i), upMinutes: up, totalMinutes: total }));
const sum = (rows: UptimeRow[]) => summarizeUptime(rows, TODAY);

describe("summarizeUptime", () => {
  it("returns null with no rows or fewer than 7 sampled days", () => {
    expect(sum([])).toBeNull();
    expect(sum(days(UPTIME_MIN_DAYS - 1))).toBeNull();
  });
  it("ignores days with zero total minutes (no division by zero)", () => {
    expect(sum([...days(6), { day: at(20), upMinutes: 0, totalMinutes: 0 }])).toBeNull();
    expect(sum([...days(7), { day: at(25), upMinutes: 0, totalMinutes: 0 }])).toEqual({ pct: 100, days: 7 });
  });
  it("rejects a tiny sample even across many days", () => {
    expect(sum(days(10, 1, 1))).toBeNull();
  });
  it("rounds DOWN to one decimal and never overstates", () => {
    expect(sum(days(7, 9996, 10000))?.pct).toBe(99.9);
    expect(sum(days(7, 9999, 10000))?.pct).toBe(99.9);
    expect(sum(days(7, 999, 1000))?.pct).toBe(99.9);
    expect(sum(days(8, 1368, 1440))?.pct).toBe(95);
  });
  it("labels the calendar span of contiguous days, capped at 30", () => {
    expect(sum(days(14))?.days).toBe(14);
    expect(sum(days(45))?.days).toBe(30);
  });
  it("labels the calendar span, not the count of sampled days, when there are gaps", () => {
    const rowsAgo = (list: number[]): UptimeRow[] => list.map((ago) => ({ day: at(ago), upMinutes: 1440, totalMinutes: 1440 }));
    // 12 sampled days over 20 calendar days: 24 >= 20
    expect(sum(rowsAgo([19, 18, 16, 14, 12, 10, 8, 6, 4, 2, 1, 0]))?.days).toBe(20);
    // 10 sampled days over 20: exactly half, passes
    expect(sum(rowsAgo([19, 17, 15, 13, 11, 9, 7, 5, 3, 0]))?.days).toBe(20);
    expect(sum(days(7))?.days).toBe(7);
    expect(sum(days(30))?.days).toBe(30);
  });
  it("returns null when the sampled days cover less than half the labelled span", () => {
    const rowsAgo = (list: number[]): UptimeRow[] => list.map((ago) => ({ day: at(ago), upMinutes: 1440, totalMinutes: 1440 }));
    expect(sum(rowsAgo([29, 26, 22, 18, 12, 6, 0]))).toBeNull();
    expect(sum(rowsAgo([19, 17, 14, 11, 8, 5, 2, 0]))).toBeNull();
  });
  it("clamps bad data so the figure never exceeds 100", () => {
    expect(sum(days(7, 2000, 1440))?.pct).toBe(100);
  });
});
