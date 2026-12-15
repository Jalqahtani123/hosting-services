import { describe, expect, it } from "vitest";
import { bytesToGb, cpuGauge, diskGauge, formatGb, hostGauges, percent, ramGauge, ramGuardTripped, toneFor } from "@/lib/host-stats";
import { csvEscape, csvResponseHeaders, minorToDecimal, toCsv, CSV_BOM } from "@/lib/csv-export";
import { parseCsv } from "@/lib/csv";
import { reduceHealth, worstHealth } from "@/lib/integration-health";
import { parseMonth, revenueByType, serverChurn, shiftMonth, topCustomers, utilization } from "@/lib/monthly-report";
import { bulkSummary } from "@/lib/bulk-summary";
import { BOARD_COLUMNS, columnOf, isDroppable, moveFor } from "@/lib/ticket-board";
import { queueAssignments, queuedIds } from "@/lib/promo-queue";

const GB = 1024 ** 3;

describe("host stats", () => {
  it("percent clamps and handles zero totals", () => {
    expect(percent(1, 4)).toBe(25);
    expect(percent(5, 4)).toBe(100);
    expect(percent(-1, 4)).toBe(0);
    expect(percent(1, 0)).toBe(0);
    expect(percent(NaN, 4)).toBe(0);
  });
  it("formats sizes", () => {
    expect(formatGb(0.5)).toBe("512 MB");
    expect(formatGb(8)).toBe("8 GB");
    expect(formatGb(3.46)).toBe("3.5 GB");
    expect(formatGb(2048)).toBe("2.0 TB");
    expect(formatGb(-1)).toBe("—");
    expect(bytesToGb(1.5 * GB)).toBe(1.5);
  });
  it("RAM gauge", () => {
    const g = ramGauge(16 * GB, 4 * GB);
    expect(g.percent).toBe(75);
    expect(g.label).toBe("12 GB / 16 GB");
    expect(g.tone).toBe("warn");
    expect(ramGauge(16 * GB, 0.5 * GB).tone).toBe("bad");
    expect(ramGauge(0, 0).percent).toBe(0);
  });
  it("CPU gauge uses load / cores", () => {
    expect(cpuGauge(2, 4).percent).toBe(50);
    expect(cpuGauge(8, 4).percent).toBe(100);
    expect(cpuGauge(1.234, 0).total).toBe(1);
    expect(cpuGauge(-3, 4).percent).toBe(0);
    expect(cpuGauge(1.5, 4).label).toBe("1.50 load / 4 cores");
  });
  it("disk gauge", () => {
    expect(diskGauge(null)).toBeNull();
    expect(diskGauge({ freeGb: 0, totalGb: 0 })).toBeNull();
    const d = diskGauge({ freeGb: 20, totalGb: 100 })!;
    expect(d.percent).toBe(80);
    expect(d.tone).toBe("warn");
    expect(d.label).toBe("20 GB free / 100 GB");
  });
  it("tones and aggregate", () => {
    expect(toneFor(10)).toBe("ok");
    expect(toneFor(75)).toBe("warn");
    expect(toneFor(90)).toBe("bad");
    const h = hostGauges({ totalMemBytes: 8 * GB, freeMemBytes: 4 * GB, load1: 1, cpuCount: 2, disk: null });
    expect(h.ram.percent).toBe(50);
    expect(h.disk).toBeNull();
  });
});

describe("RAM guard decision", () => {
  it("trips below the floor", () => {
    expect(ramGuardTripped(2, 1 * GB)).toBe(true);
    expect(ramGuardTripped(2, 2 * GB)).toBe(false);
    expect(ramGuardTripped(2, 3 * GB)).toBe(false);
  });
  it("0 = off and unknown never blocks", () => {
    expect(ramGuardTripped(0, 0)).toBe(false);
    expect(ramGuardTripped(-1, 0)).toBe(false);
    expect(ramGuardTripped(2, null)).toBe(false);
    expect(ramGuardTripped(2, undefined)).toBe(false);
    expect(ramGuardTripped(2, NaN)).toBe(false);
  });
});

describe("CSV export", () => {
  it("escapes commas, quotes and newlines", () => {
    expect(csvEscape("a,b")).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape("l1\nl2")).toBe('"l1\nl2"');
    expect(csvEscape("plain")).toBe("plain");
    expect(csvEscape(null)).toBe("");
    expect(csvEscape(undefined)).toBe("");
    expect(csvEscape(12.5)).toBe("12.5");
    expect(csvEscape(false)).toBe("false");
  });
  it("neutralises spreadsheet formulas but keeps numbers", () => {
    expect(csvEscape("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvEscape("@cmd")).toBe("'@cmd");
    expect(csvEscape("-5")).toBe("-5");
    expect(csvEscape("+1 (555)")).toBe("'+1 (555)");
  });
  it("dates serialise as ISO", () => {
    expect(csvEscape(new Date("2026-01-02T03:04:05.000Z"))).toBe("2026-01-02T03:04:05.000Z");
  });
  it("builds a BOM-prefixed CRLF document that round-trips through parseCsv", () => {
    const out = toCsv(["name", "note"], [["Ana", 'He said "go", now'], ["Bo", "ok"]]);
    expect(out.startsWith(CSV_BOM)).toBe(true);
    expect(out.endsWith("\r\n")).toBe(true);
    const rows = parseCsv(out.slice(1));
    expect(rows).toEqual([{ name: "Ana", note: 'He said "go", now' }, { name: "Bo", note: "ok" }]);
    expect(toCsv(["a"], [], { bom: false })).toBe("a\r\n");
  });
  it("money + headers", () => {
    expect(minorToDecimal(1250)).toBe("12.50");
    expect(minorToDecimal(-5)).toBe("-0.05");
    expect(minorToDecimal(0)).toBe("0.00");
    const h = csvResponseHeaders('we"ird name.csv');
    expect(h["Content-Disposition"]).toBe('attachment; filename="we_ird_name.csv"');
    expect(h["Content-Type"]).toContain("text/csv");
  });
});

describe("integration health reducer", () => {
  it("unconfigured optional = amber, required = red", () => {
    expect(reduceHealth("Stripe", { configured: false }).status).toBe("amber");
    expect(reduceHealth("PostgreSQL", { configured: false, required: true }).status).toBe("red");
  });
  it("configured without live check = green", () => {
    expect(reduceHealth("Discord", { configured: true }).status).toBe("green");
  });
  it("unreachable = red with error", () => {
    const p = reduceHealth("Crafty", { configured: true, reachable: false, error: "ECONNREFUSED" });
    expect(p.status).toBe("red");
    expect(p.tooltip).toContain("ECONNREFUSED");
  });
  it("slow = amber, fast = green", () => {
    expect(reduceHealth("PostgreSQL", { configured: true, reachable: true, latencyMs: 2000 }).status).toBe("amber");
    const ok = reduceHealth("PostgreSQL", { configured: true, reachable: true, latencyMs: 4 });
    expect(ok.status).toBe("green");
    expect(ok.tooltip).toContain("4 ms");
    expect(reduceHealth("X", { configured: true, reachable: true, latencyMs: 800, slowMs: 500 }).status).toBe("amber");
  });
  it("worst of", () => {
    const g = reduceHealth("a", { configured: true });
    const a = reduceHealth("b", { configured: false });
    const r = reduceHealth("c", { configured: false, required: true });
    expect(worstHealth([g])).toBe("green");
    expect(worstHealth([g, a])).toBe("amber");
    expect(worstHealth([g, a, r])).toBe("red");
  });
});

describe("monthly report aggregation", () => {
  const txs = [
    { type: "SERVER_PURCHASE", amount: -5000, userId: "u1", userEmail: "a@x.com" },
    { type: "RENEWAL", amount: -3000, userId: "u1", userEmail: "a@x.com" },
    { type: "RENEWAL", amount: -4000, userId: "u2", userEmail: "b@x.com" },
    { type: "UPGRADE", amount: -1000, userId: "u3", userEmail: "c@x.com" },
    { type: "DEPOSIT", amount: 99999, userId: "u1", userEmail: "a@x.com" },
    { type: "REFUND", amount: 500, userId: "u2", userEmail: "b@x.com" },
  ];
  it("revenue by type excludes deposits and refunds", () => {
    const r = revenueByType(txs);
    expect(r.total).toBe(13000);
    expect(r.rows.map((x) => x.type)).toEqual(["RENEWAL", "SERVER_PURCHASE", "UPGRADE"]);
    expect(r.rows[0]).toEqual({ type: "RENEWAL", revenue: 7000, count: 2 });
  });
  it("top customers sorted and limited", () => {
    const t = topCustomers(txs, 2);
    expect(t).toHaveLength(2);
    expect(t[0]).toMatchObject({ email: "a@x.com", spend: 8000, orders: 2 });
    expect(t[1].email).toBe("b@x.com");
  });
  it("month parsing and shifting", () => {
    const m = parseMonth("2026-02", new Date("2026-12-15T00:00:00Z"));
    expect(m.key).toBe("2026-02");
    expect(m.start.toISOString()).toBe("2026-02-01T00:00:00.000Z");
    expect(m.end.toISOString()).toBe("2026-03-01T00:00:00.000Z");
    expect(parseMonth("garbage", new Date("2026-12-15T00:00:00Z")).key).toBe("2026-12");
    expect(parseMonth("2026-13", new Date("2026-12-15T00:00:00Z")).key).toBe("2026-12");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });
  it("server churn", () => {
    const { start, end } = parseMonth("2026-03", new Date());
    const s = [
      { id: "1", createdAt: new Date("2026-03-05"), status: "RUNNING", billingState: "ACTIVE" },
      { id: "2", createdAt: new Date("2026-01-05"), deletedAt: new Date("2026-03-10"), status: "TERMINATED", billingState: "DELETED" },
      { id: "3", createdAt: new Date("2026-01-05"), deletedAt: new Date("2026-04-10"), status: "TERMINATED", billingState: "DELETED" },
      { id: "4", createdAt: new Date("2026-02-28"), status: "RUNNING", billingState: "ACTIVE" },
    ];
    expect(serverChurn(s, start, end)).toEqual({ created: 1, churned: 1 });
  });
  it("utilization", () => {
    expect(utilization(3, 10)).toEqual({ used: 3, max: 10, percent: 30 });
    expect(utilization(3, 0).percent).toBe(0);
    expect(utilization(12, 10).percent).toBe(100);
  });
});

describe("bulk summary", () => {
  it("all ok", () => {
    expect(bulkSummary("restart", [{ id: "1", name: "A", ok: true }])).toBe("Restarted 1 of 1");
  });
  it("partial failure", () => {
    const r = [
      { id: "1", name: "A", ok: true }, { id: "2", name: "B", ok: true }, { id: "3", name: "C", ok: true },
      { id: "4", name: "D", ok: false, error: "Server is suspended" },
    ];
    expect(bulkSummary("restart", r)).toBe("Restarted 3 of 4 — 1 failed: D (Server is suspended)");
  });
  it("truncates long failure lists", () => {
    const r = ["a", "b", "c", "d"].map((n) => ({ id: n, name: n, ok: false, error: "x" }));
    expect(bulkSummary("dns", r)).toBe("Re-synced DNS for 0 of 4 — 4 failed: a (x), b (x) +2 more");
  });
});

describe("ticket board rules", () => {
  it("column assignment", () => {
    expect(columnOf({ status: "OPEN", priority: "NORMAL", category: "SUPPORT" })).toBe("OPEN");
    expect(columnOf({ status: "PENDING", priority: "URGENT", category: "SUPPORT" })).toBe("URGENT");
    expect(columnOf({ status: "OPEN", priority: "NORMAL", category: "TOPUP" })).toBe("TOPUP");
    expect(columnOf({ status: "OPEN", priority: "NORMAL", category: "TOPUP", topUpCreditedAt: "x" })).toBe("OPEN");
    expect(columnOf({ status: "OPEN", priority: "URGENT", category: "WORLD_BACKUP" })).toBe("HOLD");
    expect(columnOf({ status: "RESOLVED", priority: "NORMAL", category: "SUPPORT" })).toBe("RESOLVED");
    expect(columnOf({ status: "CLOSED", priority: "NORMAL", category: "SUPPORT" })).toBeNull();
  });
  it("moves", () => {
    expect(moveFor("OPEN")).toEqual({ status: "OPEN", priority: "NORMAL" });
    expect(moveFor("URGENT")).toEqual({ priority: "URGENT" });
    expect(moveFor("RESOLVED")).toEqual({ status: "RESOLVED" });
    expect(moveFor("TOPUP")).toBeNull();
    expect(moveFor("HOLD")).toBeNull();
    expect(BOARD_COLUMNS.filter(isDroppable)).toEqual(["OPEN", "URGENT", "RESOLVED"]);
  });
});

describe("promo queue", () => {
  it("orders queued ids and ignores nulls", () => {
    expect(queuedIds([{ id: "a", barQueueOrder: 2 }, { id: "b", barQueueOrder: null }, { id: "c", barQueueOrder: 0 }])).toEqual(["c", "a"]);
  });
  it("assigns contiguous order, null for the rest, ignores unknown + duplicates", () => {
    expect(queueAssignments(["a", "b", "c"], ["c", "a", "c", "zzz"])).toEqual([
      { id: "a", barQueueOrder: 1 }, { id: "b", barQueueOrder: null }, { id: "c", barQueueOrder: 0 },
    ]);
  });
});

import { parseDateParam, serverHeaders, serverRow, txHeaders, txRow } from "@/lib/export-rows";
describe("export rows", () => {
  it("builds transaction rows with decimal money", () => {
    const r = txRow({ createdAt: new Date("2026-01-01T00:00:00Z"), type: "DEPOSIT", amount: 5000, balanceAfter: 5050, note: "a,b", user: { email: "u@x.com" }, server: null });
    expect(r).toHaveLength(txHeaders("QAR").length);
    expect(r.slice(1)).toEqual(["u@x.com", "DEPOSIT", "50.00", "50.50", "a,b", ""]);
  });
  it("builds server rows matching the header count", () => {
    const r = serverRow({ name: "S", status: "RUNNING", billingState: "ACTIVE", ramGb: 4, cpuCores: 2, storageGb: 20, monthlyPrice: 3500, port: 25600, bedrockPort: null, subdomain: "s", expiresAt: null, owner: { email: "o@x.com" }, node: { name: "Zima" } });
    expect(r).toHaveLength(serverHeaders("QAR").length)
    expect(serverHeaders("USD")).toContain("monthly USD");
    expect(r[7]).toBe("35.00");
  });
  it("parses date params", () => {
    expect(parseDateParam("2026-02-03")?.toISOString()).toBe("2026-02-03T00:00:00.000Z");
    expect(parseDateParam("2026-02-03", true)?.toISOString()).toBe("2026-02-03T23:59:59.999Z");
    expect(parseDateParam("nope")).toBeNull();
    expect(parseDateParam("2026-13-45")).toBeNull();
    expect(parseDateParam(null)).toBeNull();
  });
});
