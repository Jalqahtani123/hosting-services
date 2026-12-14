import { describe, expect, it } from "vitest";
import { cronMatches, isDue, isValidCron, nextRun, QATAR_OFFSET_MINUTES } from "@/lib/cron";

const utc = (s: string) => new Date(`${s}Z`);

describe("cron", () => {
  it("validates expressions", () => {
    expect(isValidCron("0 5 * * *")).toBe(true);
    expect(isValidCron("*/15 0-6 1,15 * 1-5")).toBe(true);
    expect(isValidCron("60 * * * *")).toBe(false);
    expect(isValidCron("* * *")).toBe(false);
    expect(isValidCron("*/0 * * * *")).toBe(false);
  });

  it("matches minute/hour/step fields in UTC", () => {
    expect(cronMatches("*/15 * * * *", utc("2026-12-14T10:30:00"))).toBe(true);
    expect(cronMatches("*/15 * * * *", utc("2026-12-14T10:31:00"))).toBe(false);
    expect(cronMatches("0 4 * * *", utc("2026-12-14T04:00:00"))).toBe(true);
  });

  it("evaluates in Qatar time (UTC+3)", () => {
    // 05:00 in Doha is 02:00 UTC
    expect(cronMatches("0 5 * * *", utc("2026-12-14T02:00:00"), QATAR_OFFSET_MINUTES)).toBe(true);
    expect(cronMatches("0 5 * * *", utc("2026-12-14T05:00:00"), QATAR_OFFSET_MINUTES)).toBe(false);
    // Friday 06:00 Doha = Friday 03:00 UTC (2026-12-18 is a Friday)
    expect(cronMatches("0 6 * * 5", utc("2026-12-18T03:00:00"), QATAR_OFFSET_MINUTES)).toBe(true);
  });

  it("uses OR semantics when both day fields are restricted", () => {
    // 2026-12-14 is a Monday
    expect(cronMatches("0 0 1 * 1", utc("2026-12-14T00:00:00"))).toBe(true);
    expect(cronMatches("0 0 1 * 2", utc("2026-12-14T00:00:00"))).toBe(false);
  });

  it("treats 7 as Sunday", () => {
    expect(cronMatches("0 0 * * 7", utc("2026-12-13T00:00:00"))).toBe(true);
  });

  it("only fires once per minute", () => {
    const now = utc("2026-12-14T02:00:20");
    expect(isDue("0 5 * * *", null, now, QATAR_OFFSET_MINUTES)).toBe(true);
    expect(isDue("0 5 * * *", utc("2026-12-14T02:00:05"), now, QATAR_OFFSET_MINUTES)).toBe(false);
    expect(isDue("0 5 * * *", utc("2026-12-13T02:00:05"), now, QATAR_OFFSET_MINUTES)).toBe(true);
  });

  it("computes the next run", () => {
    expect(nextRun("0 5 * * *", utc("2026-12-14T03:00:00"), QATAR_OFFSET_MINUTES)?.toISOString()).toBe("2026-12-15T02:00:00.000Z");
  });
});
