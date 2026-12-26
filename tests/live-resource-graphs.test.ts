import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Telemetry } from "@/lib/provisioner/types";
import {
  AXIS_TICKS_MS, MAX_HISTORY_POINTS, agoLabel, appendSample, chartKeyAction, chartMax, indexFromPointer, moveCursor, nextPollDelay, niceMax, parseHistoryRange,
  relativeLabel, summarize, toSegments, xFraction, yFraction,
} from "@/lib/graph-math";
import {
  BUCKET_MS, HISTORY_CAP, MAX_SERVERS, clearTelemetryHistory, getHistory, readSamples, recordTelemetry, resetTelemetryHistoryForTests, telemetryHistoryStats,
} from "@/lib/telemetry-history";
import { LAG_THRESHOLDS, tpsTone } from "@/lib/lag";
import { CLEAR, SUSTAIN_MS, evaluateLagWarnings, parseDismissed, reconcileDismissed, serializeDismissed, visibleKinds, type LagLimits, type LagSample } from "@/lib/lag-warning";
import { DICT, translate } from "@/lib/i18n-dict";
import { I18nProvider } from "@/components/i18n-provider";
import { MetricChart } from "@/components/metric-chart";
import { createPoller } from "@/lib/telemetry-poller";
import { APP_PANEL_GRAPHS_DICT } from "@/lib/i18n-app-panel-graphs";

const h = vi.hoisted(() => ({ user: null as unknown, access: null as unknown }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.user }));
vi.mock("@/lib/access", () => ({ getServerAccess: async () => h.access }));

const read = (p: string) => readFileSync(p, "utf8");
const T0 = 1_800_000_000_000;
const tel = (at: number, over: Partial<Telemetry> = {}): Telemetry => ({
  status: "RUNNING", cpuPercent: 50, memoryMb: 1000, memoryLimitMb: 2048, tps: 20, players: 2, maxPlayers: 20, playerNames: [], uptimeSec: 600, diskMb: 500, netRxBytes: 0, netTxBytes: 0, at, ...over,
});

describe("telemetry history ring buffer", () => {
  beforeEach(() => resetTelemetryHistoryForTests());

  it("keeps at most 2880 samples per server and drops the oldest", () => {
    for (let i = 0; i < HISTORY_CAP + 50; i++) expect(recordTelemetry("s1", tel(T0 + i * 30_000), T0 + i * 30_000)).toBe(true);
    const s = readSamples("s1");
    expect(s).toHaveLength(HISTORY_CAP);
    expect(s[0].at).toBe(T0 + 50 * 30_000);
    expect(s[s.length - 1].at).toBe(T0 + (HISTORY_CAP + 49) * 30_000);
  });

  it("covers a full 24 hours even when the live route reports every 3 s (one sample per 30 s bucket)", () => {
    const end = T0 + 25 * 3_600_000;
    for (let at = T0; at <= end; at += 3_000) recordTelemetry("s1", tel(at), at);
    const s = readSamples("s1");
    expect(s.length).toBe(HISTORY_CAP);
    expect(s[s.length - 1].at - s[0].at).toBeGreaterThanOrEqual(24 * 3_600_000 - 2 * BUCKET_MS);
    expect(HISTORY_CAP * BUCKET_MS).toBeGreaterThanOrEqual(24 * 3_600_000);
  });

  it("allocates on demand and stays small: a young ring is tiny, a full one is about 140 KB, the worst case under 45 MB", () => {
    recordTelemetry("s1", tel(T0), T0);
    expect(telemetryHistoryStats().bytes).toBeLessThan(10_000);
    for (let i = 1; i < HISTORY_CAP; i++) recordTelemetry("s1", tel(T0 + i * 30_000), T0 + i * 30_000);
    const full = telemetryHistoryStats().bytes;
    expect(full).toBeLessThan(150_000);
    expect(full * MAX_SERVERS).toBeLessThan(45_000_000);
    expect(readSamples("s1")).toHaveLength(HISTORY_CAP);
  });

  it("keeps data intact when a ring grows (values and timestamps survive)", () => {
    for (let i = 0; i < 400; i++) recordTelemetry("s1", tel(T0 + i * 30_000, { cpuPercent: i, tps: i % 2 ? null : 19 }), T0 + i * 30_000);
    const s = readSamples("s1");
    expect(s).toHaveLength(400);
    expect(s.map((x) => x.cpu)).toEqual(Array.from({ length: 400 }, (_, i) => i));
    expect(s[3].tps).toBeNull();
    expect(s[4].tps).toBe(19);
  });

  it("dedupes readings that are too close together or out of order, and ignores servers that are not running", () => {
    expect(recordTelemetry("s1", tel(T0), T0)).toBe(true);
    expect(recordTelemetry("s1", tel(T0 + 3_000), T0 + 3_000)).toBe(false);
    expect(recordTelemetry("s1", tel(T0 + 20_000), T0 + 20_000)).toBe(false); // same 30 s bucket
    expect(recordTelemetry("s1", tel(T0 - 10_000), T0)).toBe(false);
    expect(recordTelemetry("s1", tel(T0 + BUCKET_MS), T0 + BUCKET_MS)).toBe(true);
    expect(recordTelemetry("s1", tel(T0 + 100_000, { status: "STOPPED" }), T0 + 100_000)).toBe(false);
    expect(readSamples("s1")).toHaveLength(2);
  });

  it("refuses a reading that was already in flight when the server was terminated or archived", () => {
    recordTelemetry("s1", tel(T0), T0);
    clearTelemetryHistory("s1", T0 + 40_000);
    expect(recordTelemetry("s1", tel(T0 + 35_000), T0 + 50_000)).toBe(false);
    expect(readSamples("s1")).toEqual([]);
    expect(recordTelemetry("s1", tel(T0 + 70_000), T0 + 70_000)).toBe(true); // a genuine later reading (restored server) is fine
  });

  it("stores only the compact numeric fields (null TPS and disk stay null) and sanitises bad numbers", () => {
    recordTelemetry("s1", tel(T0, { tps: null, diskMb: null, cpuPercent: Number.NaN, playerNames: ["secret"] }), T0);
    const [s] = readSamples("s1");
    expect(s.tps).toBeNull();
    expect(s.diskMb).toBeNull();
    expect(s.cpu).toBe(0);
    expect(Object.keys(s).sort()).toEqual(["at", "cpu", "diskMb", "memLimitMb", "memMb", "players", "rx", "tps", "tx"]);
  });

  it("prunes a server's history on clear", () => {
    recordTelemetry("s1", tel(T0), T0);
    recordTelemetry("s2", tel(T0), T0);
    clearTelemetryHistory("s1");
    expect(readSamples("s1")).toEqual([]);
    expect(readSamples("s2")).toHaveLength(1);
  });

  it("is bounded in the number of servers: a full store of live servers refuses new ones instead of thrashing", () => {
    for (let i = 0; i < MAX_SERVERS + 20; i++) recordTelemetry(`srv${i}`, tel(T0 + i * 1000), T0 + i * 1000);
    expect(telemetryHistoryStats().servers).toBe(MAX_SERVERS);
    expect(readSamples("srv0")).toHaveLength(1); // the live servers keep their history
    expect(readSamples(`srv${MAX_SERVERS + 19}`)).toEqual([]);
  });

  it("makes room for a new server from rings that stopped reporting", () => {
    for (let i = 0; i < MAX_SERVERS; i++) recordTelemetry(`srv${i}`, tel(T0), T0);
    const later = T0 + 20 * 60_000;
    expect(recordTelemetry("fresh", tel(later), later)).toBe(true);
    expect(telemetryHistoryStats().servers).toBeLessThanOrEqual(MAX_SERVERS);
    expect(readSamples("fresh")).toHaveLength(1);
  });

  it("drops servers that have not reported for over a day when a new one arrives", () => {
    recordTelemetry("old", tel(T0), T0);
    const later = T0 + 26 * 3_600_000;
    recordTelemetry("new", tel(later), later);
    expect(readSamples("old")).toEqual([]);
  });

  it("lives on globalThis so route bundles share one buffer", () => {
    expect(read("src/lib/telemetry-history.ts")).toContain("globalThis");
  });

  it("returns every sample as a point when there are few, with min / avg / max over the range", () => {
    const now = T0 + 10 * 30_000;
    for (let i = 0; i <= 10; i++) recordTelemetry("s1", tel(T0 + i * 30_000, { cpuPercent: i * 10, tps: i === 4 ? 12 : 20 }), now);
    const h = getHistory("s1", "1h", now);
    expect(h.points).toHaveLength(11);
    expect(h.summary.cpu).toMatchObject({ min: 0, max: 100, avg: 50, current: 100 });
    expect(h.summary.tps?.min).toBe(12);
    expect(h.memLimitMb).toBe(2048);
    expect(h.sampleCount).toBe(11);
  });

  it("downsamples to at most 240 points and keeps a short TPS dip visible as tpsMin", () => {
    const now = T0 + HISTORY_CAP * 30_000;
    for (let i = 0; i < HISTORY_CAP; i++) recordTelemetry("s1", tel(T0 + i * 30_000, { tps: i === 1500 ? 3 : 20, cpuPercent: 40 }), now);
    const h = getHistory("s1", "24h", now);
    expect(h.points.length).toBeLessThanOrEqual(MAX_HISTORY_POINTS);
    expect(h.points.length).toBeGreaterThan(200);
    expect(Math.min(...h.points.map((p) => p.tpsMin ?? 99))).toBe(3);
    expect(h.points.every((p) => p.cpu === 40)).toBe(true);
    for (let i = 1; i < h.points.length; i++) expect(h.points[i].t).toBeGreaterThan(h.points[i - 1].t);
  });

  it("only returns samples inside the requested range and derives KB/s from the counters", () => {
    const now = T0 + 3_600_000;
    for (let i = 0; i < 121; i++) recordTelemetry("s1", tel(T0 + i * 30_000, { netRxBytes: i * 30 * 1024, netTxBytes: 0 }), now);
    const h = getHistory("s1", "5m", now);
    expect(h.points.every((p) => p.t >= now - 300_000)).toBe(true);
    expect(h.points[h.points.length - 1].netKBps).toBeCloseTo(1, 5);
  });

  it("an unknown server has an empty history and null summaries", () => {
    const h = getHistory("nope", "5m", T0);
    expect(h.points).toEqual([]);
    expect(h.summary.cpu).toBeNull();
    expect(h.oldestAt).toBeNull();
  });
});

describe("range parsing and graph maths", () => {
  it("accepts only 5m, 1h and 24h", () => {
    expect(parseHistoryRange("5m")).toBe("5m");
    expect(parseHistoryRange("1h")).toBe("1h");
    expect(parseHistoryRange("24h")).toBe("24h");
    for (const bad of ["live", "7d", "", "5M", null, undefined]) expect(parseHistoryRange(bad as string | null)).toBeNull();
  });
  it("summarize skips nulls and reports current as the newest reading", () => {
    expect(summarize([null, 2, 4, null, 6])).toEqual({ min: 2, max: 6, avg: 4, current: 6 });
    expect(summarize([null, null])).toBeNull();
    expect(summarize([])).toBeNull();
  });
  it("scales: CPU by vCPU, RAM and disk by limit (never by data), TPS 0-20, others autoscale", () => {
    const lim = { cpuCores: 3, ramMb: 4096, diskMb: 25600, maxPlayers: 20 };
    expect(chartMax("cpu", lim, [5, 6])).toBe(300);
    expect(chartMax("cpu", { ...lim, cpuCores: 0 }, [5])).toBe(100);
    expect(chartMax("ram", lim, [100])).toBe(4096);
    expect(chartMax("ram", lim, [5000])).toBe(5000);
    expect(chartMax("disk", lim, [1])).toBe(25600);
    expect(chartMax("disk", { ...lim, diskMb: null }, [90])).toBe(100);
    expect(chartMax("tps", lim, [20])).toBe(20);
    expect(chartMax("players", lim, [3])).toBe(20);
    expect(chartMax("net", lim, [])).toBe(1);
    expect(niceMax(37)).toBe(50);
    expect(niceMax(0)).toBe(1);
  });
  it("positions values and times inside 0..1", () => {
    expect(yFraction(50, 100)).toBe(0.5);
    expect(yFraction(500, 100)).toBe(1);
    expect(yFraction(-4, 100)).toBe(0);
    expect(yFraction(4, 0)).toBe(0);
    expect(xFraction(1000, 1000, 100)).toBe(1);
    expect(xFraction(900, 1000, 100)).toBe(0);
    expect(xFraction(950, 1000, 100)).toBe(0.5);
    expect(xFraction(0, 1000, 100)).toBe(0);
  });
  it("breaks the line at null readings instead of drawing zero", () => {
    const seg = toSegments([{ t: 1, v: 1 }, { t: 2, v: null }, { t: 3, v: 2 }, { t: 4, v: 3 }], 4, 3, 10);
    expect(seg.map((s) => s.length)).toEqual([1, 2]);
  });
  it("labels the time axis relatively in English, oldest first, ending at now", () => {
    const en = (k: string, v?: Record<string, string | number>) => translate("en", k, v);
    expect(relativeLabel(0, en)).toBe("now");
    expect(relativeLabel(30_000, en)).toBe("-30s");
    expect(relativeLabel(60_000, en)).toBe("-1m");
    expect(relativeLabel(21_600_000, en)).toBe("-6h");
    for (const ticks of Object.values(AXIS_TICKS_MS)) {
      expect(ticks[ticks.length - 1]).toBe(0);
      expect([...ticks].sort((a, b) => b - a)).toEqual([...ticks]);
    }
    expect(agoLabel(2000, en)).toBe("now");
    expect(agoLabel(45_000, en)).toBe("-45s");
    expect(agoLabel(80_000, en)).toBe("-1m 20s");
    expect(agoLabel(120_000, en)).toBe("-2m");
    expect(agoLabel(3_900_000, en)).toBe("-1h 5m");
  });
  it("labels the time axis in Arabic with Arabic words and Latin digits", () => {
    const ar = (k: string, v?: Record<string, string | number>) => translate("ar", k, v);
    expect(relativeLabel(0, ar)).toBe("الآن");
    expect(relativeLabel(300_000, ar)).toBe("قبل 5 د");
    expect(relativeLabel(21_600_000, ar)).toBe("قبل 6 س");
    expect(relativeLabel(30_000, ar)).toBe("قبل 30 ث");
    expect(agoLabel(80_000, ar)).toBe("قبل 1 د و20 ث");
    for (const ms of [0, 30_000, 60_000, 90_000, 3_600_000, 3_900_000]) {
      expect(relativeLabel(ms, ar)).not.toMatch(/[\u0660-\u0669]|-\d+[smh]/);
      expect(agoLabel(ms, ar)).not.toMatch(/[\u0660-\u0669]|-\d+[smh]/);
    }
  });
  it("moves the keyboard cursor with the arrow keys and clamps at the ends", () => {
    expect(moveCursor(null, "ArrowLeft", 5)).toBe(4);
    expect(moveCursor(null, "ArrowRight", 5)).toBe(4);
    expect(moveCursor(4, "ArrowLeft", 5)).toBe(3);
    expect(moveCursor(0, "ArrowLeft", 5)).toBe(0);
    expect(moveCursor(4, "ArrowRight", 5)).toBe(4);
    expect(moveCursor(2, "ArrowRight", 5)).toBe(3);
    expect(moveCursor(2, "Home", 5)).toBe(0);
    expect(moveCursor(2, "End", 5)).toBe(4);
    expect(moveCursor(15, "PageDown", 30)).toBe(5);
    expect(moveCursor(25, "PageUp", 30)).toBe(29);
    expect(moveCursor(2, "a", 5)).toBeNull();
    expect(moveCursor(0, "ArrowLeft", 0)).toBeNull();
  });
  it("finds the sample nearest to the pointer, left = older whatever the page direction", () => {
    const times = [0, 50, 100];
    expect(indexFromPointer(0, 0, 200, times, 100, 100)).toBe(0);
    expect(indexFromPointer(200, 0, 200, times, 100, 100)).toBe(2);
    expect(indexFromPointer(100, 0, 200, times, 100, 100)).toBe(1);
    expect(indexFromPointer(-50, 0, 200, times, 100, 100)).toBe(0);
    expect(indexFromPointer(5, 0, 0, times, 100, 100)).toBeNull();
    expect(indexFromPointer(5, 0, 100, [], 100, 100)).toBeNull();
  });
  it("backs off polling after errors up to 30 s and appends samples in order only", () => {
    expect([0, 1, 2, 3, 9].map((f) => nextPollDelay(3000, f))).toEqual([3000, 6000, 12_000, 24_000, 30_000]);
    expect(nextPollDelay(3000, -1)).toBe(3000);
    let l: { at: number }[] = [];
    for (let i = 1; i <= 5; i++) l = appendSample(l, { at: i }, 3);
    expect(l.map((x) => x.at)).toEqual([3, 4, 5]);
    expect(appendSample(l, { at: 5 }, 3)).toBe(l);
    expect(appendSample(l, { at: 2 }, 3)).toBe(l);
  });
});

describe("lag warning thresholds and hysteresis", () => {
  const limits: LagLimits = { cpuCores: 2, ramMb: 4096, diskMb: 10_240 };
  const sample = (at: number, o: Partial<LagSample> = {}): LagSample => ({ at, status: "RUNNING", tps: 20, cpuPercent: 40, memoryMb: 1000, diskMb: 1000, players: 5, uptimeSec: 900, ...o });
  const run = (n: number, o: (i: number) => Partial<LagSample>, from = 0, step = 3000) => Array.from({ length: n }, (_, i) => sample(T0 + (from + i) * step, o(from + i)));

  it("uses the profiler's thresholds for the summary chip colours", () => {
    expect(tpsTone(null)).toBe("none");
    expect(tpsTone(20)).toBe("good");
    expect(tpsTone(LAG_THRESHOLDS.tpsGood)).toBe("good");
    expect(tpsTone(19.4)).toBe("warn");
    expect(tpsTone(17)).toBe("warn");
    expect(tpsTone(16.9)).toBe("bad");
    const chip = read("src/components/panel/header-summary.tsx");
    expect(chip).toContain("tpsTone(tps)");
    expect(chip).not.toMatch(/tps >= 18|tps >= 15/);
  });
  it("does not warn before the breach has lasted 30 s", () => {
    expect(evaluateLagWarnings(run(5, () => ({ tps: 10 })), limits).size).toBe(0);
    expect(evaluateLagWarnings(run(11, () => ({ tps: 10 })), limits).has("tps")).toBe(true);
  });
  it("one good reading inside the window prevents a warning", () => {
    expect(evaluateLagWarnings(run(12, (i) => ({ tps: i === 6 ? 19 : 10 })), limits).size).toBe(0);
  });
  it("RAM at 90 percent and above warns, CPU over 90 percent of the vCPU limit warns, disk at 95 percent warns", () => {
    const s = run(12, () => ({ memoryMb: 3800, cpuPercent: 190, diskMb: 9900 }));
    expect([...evaluateLagWarnings(s, limits)].sort()).toEqual(["cpu", "disk", "ram"]);
    expect(evaluateLagWarnings(run(12, () => ({ memoryMb: 3600 })), limits).has("ram")).toBe(false);
  });
  it("an idle server with high RAM is not a warning (Java reserves its heap)", () => {
    expect(evaluateLagWarnings(run(12, () => ({ memoryMb: 4000, players: 0 })), limits).has("ram")).toBe(false);
  });
  it("hysteresis: stays on while only partly recovered, clears once every reading is past the clear level", () => {
    const on = evaluateLagWarnings(run(11, () => ({ tps: 10 })), limits);
    expect(on.has("tps")).toBe(true);
    const between = run(11, () => ({ tps: 18 }), 11);
    expect(18).toBeLessThan(CLEAR.tps);
    expect(evaluateLagWarnings(between, limits, on).has("tps")).toBe(true);
    const flap = run(11, (i) => ({ tps: i % 2 ? 19.9 : 17.5 }), 22);
    expect(evaluateLagWarnings(flap, limits, on).has("tps")).toBe(true);
    const recovered = run(11, () => ({ tps: 19.9 }), 33);
    expect(evaluateLagWarnings(recovered, limits, on).has("tps")).toBe(false);
  });
  it("too little data keeps the current state; start-up, offline and unreported TPS never warn", () => {
    const on = new Set(["tps" as const]);
    expect(evaluateLagWarnings(run(3, () => ({ tps: 20 })), limits, on).has("tps")).toBe(true);
    expect(evaluateLagWarnings(run(12, () => ({ tps: 5, uptimeSec: 30 })), limits).size).toBe(0);
    expect(evaluateLagWarnings([...run(11, () => ({ tps: 5 })), sample(T0 + 40_000, { status: "STOPPED" })], limits).size).toBe(0);
    expect(evaluateLagWarnings(run(12, () => ({ tps: null })), limits).has("tps")).toBe(false);
    expect(evaluateLagWarnings([], limits).size).toBe(0);
    expect(SUSTAIN_MS).toBe(30_000);
  });
});

describe("history route access control", () => {
  const call = async (qs = "range=5m") => {
    const { GET } = await import("../src/app/api/servers/[id]/telemetry/history/route");
    return GET(new Request(`http://x/api/servers/s9/telemetry/history?${qs}`), { params: Promise.resolve({ id: "s9" }) });
  };
  beforeEach(() => {
    resetTelemetryHistoryForTests();
    h.user = { id: "u1" };
    h.access = { server: { id: "s9", status: "RUNNING" }, perms: {} };
  });

  it("401 without a session and 404 for an unknown or foreign server", async () => {
    h.user = null;
    expect((await call()).status).toBe(401);
    h.user = { id: "u1" };
    h.access = null;
    const res = await call();
    expect(res.status).toBe(404);
    expect(JSON.stringify(await res.json())).not.toMatch(/cpu|points/);
  });
  it("400 for a bad range and 200 with downsampled data for an allowed server", async () => {
    expect((await call("range=7d")).status).toBe(400);
    recordTelemetry("s9", tel(Date.now() - 60_000));
    const res = await call("range=1h");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.range).toBe("1h");
    expect(body.points).toHaveLength(1);
    expect(JSON.stringify(body)).not.toMatch(/containerId|pterodactyl|crafty|uuid|node/i);
  });
  it("shares the live route's access rule and clears the history of a terminated server", async () => {
    const src = read("src/app/api/servers/[id]/telemetry/history/route.ts");
    expect(src).toContain("getServerAccess(id, user)");
    expect(src).toContain("Cache-Control");
    recordTelemetry("s9", tel(Date.now() - 60_000));
    h.access = { server: { id: "s9", status: "TERMINATED" }, perms: {} };
    expect((await (await call()).json()).points).toEqual([]);
  });
  it("is fed by the watchdog and live telemetry and pruned on terminate, archive and removal", () => {
    expect(read("src/lib/watchdog.ts")).toContain("recordTelemetry(s.id, t)");
    expect(read("src/lib/servers.ts")).toContain("recordTelemetry(serverId, shown)");
    for (const f of ["src/lib/servers.ts", "src/lib/server-archive-ops.ts", "src/lib/server-removal.ts"]) expect(read(f), f).toContain("clearTelemetryHistory(");
  });
});

describe("EN/AR parity and wording", () => {
  it("every graph and lag-warning key has English and Arabic with the same placeholders, and is in the app dictionary", () => {
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [k, e] of Object.entries(APP_PANEL_GRAPHS_DICT)) {
      expect(DICT[k], k).toEqual(e);
      expect(e.en.trim(), k).not.toBe("");
      if (/[A-Za-z]/.test(e.en.replace(/\{\w+\}/g, ""))) expect(/[\u0600-\u06FF]/.test(e.ar), `${k} has no Arabic`).toBe(true);
      expect(ph(e.ar), k).toEqual(ph(e.en));
    }
  });
  it("covers every key the new components ask for, and says the history starts at the last restart", () => {
    const files = ["src/components/metric-chart.tsx", "src/components/panel/resource-graphs.tsx", "src/components/panel/lag-warning.tsx", "src/components/panel/resources.tsx"].map(read).join("\n");
    for (const m of files.matchAll(/\bt\(\s*"(panel\.[A-Za-z0-9_.]+)"/g)) expect(DICT[m[1]], m[1]).toBeTruthy();
    for (const r of ["live", "5m", "1h", "24h"]) {
      expect(DICT[`panel.graphs.range.${r}`]).toBeTruthy();
      expect(DICT[`panel.graphs.rangeName.${r}`]).toBeTruthy();
    }
    for (const k of ["tps", "ram", "cpu", "disk"]) for (const s of ["t", "d"]) expect(DICT[`panel.lagwarn.${k}.${s}`], k).toBeTruthy();
    expect(DICT["panel.graphs.note.history"].en).toMatch(/restart/);
    expect(DICT["panel.graphs.note.history"].en).toMatch(/shared/);
    expect(DICT["panel.graphs.note.history"].ar).toMatch(/إعادة تشغيل/);
  });
  it("customer-facing text never names a provisioner", () => {
    for (const e of Object.values(APP_PANEL_GRAPHS_DICT)) expect(`${e.en} ${e.ar}`).not.toMatch(/pterodactyl|crafty|docker|wings|rcon/i);
  });
});

import { LagWarning } from "@/components/panel/lag-warning";
import { LiveResources } from "@/components/panel/resources";
const LiveResourcesForTest = () => createElement(LiveResources, { history: [tel(T0), tel(T0 + 3000, { netRxBytes: 3072 })], onOpen: () => undefined });
const LagWarningForTest = ({ history }: { history: Telemetry[] }) => createElement(LagWarning, { serverId: "s1", history, limits: { cpuCores: 1, ramMb: 1024, diskMb: 1024 } });

describe("accessibility and structure of the new components", () => {
  const chart = read("src/components/metric-chart.tsx");
  const pts = Array.from({ length: 12 }, (_, i) => ({ t: T0 + i * 3000, v: i * 10 }));
  const render = (props: Partial<Parameters<typeof MetricChart>[0]> = {}, lang: "en" | "ar" = "en") =>
    renderToStaticMarkup(createElement(I18nProvider, { lang, children: createElement(MetricChart, { testId: "g", title: "CPU", points: pts, endT: pts[11].t, range: "live", max: 200, format: (v: number) => `${v}%`, ...props }) }));

  it("renders a focusable slider with a spoken value, a hidden summary and a data table toggle", () => {
    const html = render();
    expect(html).toMatch(/role="slider"[^>]*tabindex="0"/);
    expect(html).toContain('aria-valuemax="11"');
    expect(html).toContain('aria-valuenow="11"');
    expect(html).toContain('aria-valuetext="now: 110%"');
    expect(html).toMatch(/class="sr-only"[^>]*>CPU over the last 2 minutes: now 110%, lowest 0%, average 55%, highest 110%\./);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('data-testid="g-current"');
    expect(html).toContain('data-testid="g-axis"');
    expect(html).not.toContain("<table"); // hidden until toggled
  });
  it("keeps the plot and numbers LTR in Arabic pages and translates the axis and labels", () => {
    const html = render({}, "ar");
    expect(html).toContain('dir="ltr"');
    expect(html).toContain("قبل 1 د");
    expect(html).toContain("الأدنى");
    expect(html).not.toMatch(/-\d+[smh]</);
  });
  it("shows neutral states instead of a plot", () => {
    for (const state of ["empty", "unavailable"] as const) {
      const html = render({ state, message: "Not reported by this server type" });
      expect(html).toContain(`data-state="${state}"`);
      expect(html).toContain('role="status"');
      expect(html).not.toContain('role="slider"');
    }
    expect(render({ points: [{ t: T0, v: null }, { t: T0 + 3000, v: null }] })).toContain('data-state="empty"');
  });
  it("uses fixed scales and no new colours or animation", () => {
    const html = render({ bands: [{ from: 0, to: 17, tone: "bad" }], max: 20 });
    expect(html).toContain("var(--status-offline)");
    expect(chart).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(chart).not.toMatch(/animate-|transition-/);
    expect(html).toContain("touch-pan-y");
  });
  it("keyboard: arrows, Home, End and Escape act; modifier shortcuts and other keys are left to the browser", () => {
    expect(chartKeyAction({ key: "ArrowLeft" }, null, 12)).toEqual({ next: 11, handled: true });
    expect(chartKeyAction({ key: "ArrowLeft" }, 11, 12)).toEqual({ next: 10, handled: true });
    expect(chartKeyAction({ key: "Home" }, 5, 12)).toEqual({ next: 0, handled: true });
    expect(chartKeyAction({ key: "End" }, 5, 12)).toEqual({ next: 11, handled: true });
    expect(chartKeyAction({ key: "Escape" }, 5, 12)).toEqual({ next: null, handled: true });
    expect(chartKeyAction({ key: "Escape" }, null, 12).handled).toBe(false);
    for (const mod of ["altKey", "ctrlKey", "metaKey"] as const) expect(chartKeyAction({ key: "ArrowLeft", [mod]: true }, 5, 12)).toEqual({ next: 5, handled: false });
    expect(chartKeyAction({ key: "Tab" }, 5, 12).handled).toBe(false);
    expect(chart).toContain("chartKeyAction(e, idx, points.length)");
  });
  it("range buttons are 44px touch targets in a labelled group, charts stack in one column on phones", () => {
    const g = read("src/components/panel/resource-graphs.tsx");
    expect(g).toContain("min-h-11 min-w-11");
    expect(g).toContain("aria-pressed");
    expect(g).toContain('role="group"');
    expect(g).toContain("grid-cols-1");
    expect(g).toContain("lg:grid-cols-2");
  });
  it("shows a neutral not-reported state for TPS, keeps old history data on a failed refresh and starts the first network point at null", () => {
    const g = read("src/components/panel/resource-graphs.tsx");
    for (const k of ["panel.graphs.notReported", "panel.graphs.loading", "panel.graphs.empty", "panel.graphs.emptyHistory", "panel.graphs.error", "panel.graphs.offline", "panel.graphs.stale"]) expect(g, k).toContain(k);
    expect(g).toContain("hist.error && !hist.data");
    expect(g).toContain("i === 0 ? null");
    expect(g).toContain("ar-u-nu-latn");
  });
  it("the Resources tool is wired into the panel and the Console keeps only a compact link", () => {
    const panel = read("src/components/panel/server-panel.tsx");
    expect(panel).toContain('tool === "resources" && <ResourceGraphs');
    expect(panel).toContain("<LagWarning");
    const compact = renderToStaticMarkup(createElement(I18nProvider, { lang: "en", children: createElement(LiveResourcesForTest) }));
    expect(compact).toContain('data-testid="open-resources"');
    expect(compact).not.toContain("<svg viewBox"); // no chart on the console
  });
  it("the lag-profiler emoji is hidden from screen readers and KB/s is translated", () => {
    expect(read("src/components/panel/lag-profiler.tsx")).toContain('<span aria-hidden="true">💡</span>');
    expect(read("src/components/panel/resources.tsx")).not.toContain("KB/s");
  });
  it("the stale e2e ids now match the real summary ids", () => {
    const e2e = read("e2e/qa-customer.spec.ts");
    expect(e2e).not.toMatch(/live-(cpu|memory|disk|tps)/);
    for (const id of ["summary-cpu", "summary-ram", "summary-disk", "summary-tps"]) expect(read("src/components/panel/header-summary.tsx")).toContain(`"${id}"`);
  });
  it("no dead keys remain", () => {
    expect(DICT["panel.graphs.stat.current"]).toBeUndefined();
    expect(DICT["panel.net.label"]).toBeUndefined();
  });
});

describe("polling behaviour (the loop behind useTelemetry and useHistory)", () => {
  type Timer = { fn: () => void; ms: number; id: number };
  const make = (over: { hidden?: boolean; results?: (boolean | "throw")[]; baseMs?: number; capMs?: number } = {}) => {
    const env = { hidden: over.hidden ?? false, timers: [] as Timer[], next: 1, calls: 0, concurrent: 0, maxConcurrent: 0, release: [] as (() => void)[], results: [...(over.results ?? [])] };
    const poller = createPoller({
      baseMs: over.baseMs ?? 3000,
      capMs: over.capMs,
      isHidden: () => env.hidden,
      setTimer: (fn, ms) => {
        const id = env.next++;
        env.timers.push({ fn, ms, id });
        return id;
      },
      clearTimer: (h) => {
        env.timers = env.timers.filter((t) => t.id !== h);
      },
      run: async () => {
        env.calls++;
        env.concurrent++;
        env.maxConcurrent = Math.max(env.maxConcurrent, env.concurrent);
        await new Promise<void>((r) => env.release.push(r));
        env.concurrent--;
        const r = env.results.shift() ?? true;
        if (r === "throw") throw new Error("x");
        return r;
      },
    });
    const finish = async () => {
      env.release.shift()?.();
      await new Promise((r) => setTimeout(r, 0));
    };
    return { env, poller, finish };
  };

  it("polls once at a time and schedules the next poll only after the request finishes", async () => {
    const { env, poller, finish } = make();
    void poller.start();
    void poller.start();
    expect(env.calls).toBe(1);
    expect(poller.inFlight()).toBe(true);
    expect(env.timers).toHaveLength(0);
    await finish();
    expect(env.timers.map((t) => t.ms)).toEqual([3000]);
    env.timers[0].fn();
    expect(env.calls).toBe(2);
    expect(env.maxConcurrent).toBe(1);
  });
  it("does nothing while the tab is hidden and refreshes at once when it comes back", async () => {
    const { env, poller, finish } = make({ hidden: true });
    await poller.start();
    expect(env.calls).toBe(0);
    expect(env.timers).toHaveLength(0);
    env.hidden = false;
    poller.onVisibilityChange();
    expect(env.calls).toBe(1);
    await finish();
    env.hidden = true;
    poller.onVisibilityChange(); // cancels the pending timer
    expect(env.timers).toHaveLength(0);
  });
  it("backs off after failures (3, 6, 12 s ... capped at 30 s) and resets after a success", async () => {
    const { env, poller, finish } = make({ results: [false, "throw", false, false, false, false, true] });
    const delays: number[] = [];
    void poller.start();
    for (let i = 0; i < 7; i++) {
      await finish();
      const t = env.timers.pop()!;
      delays.push(t.ms);
      t.fn();
    }
    expect(delays).toEqual([6000, 12_000, 24_000, 30_000, 30_000, 30_000, 3000]);
    expect(poller.failures()).toBe(0);
  });
  it("history polling waits longer: 30 s, then 60 s, 120 s, up to its cap", async () => {
    const { env, poller, finish } = make({ baseMs: 30_000, capMs: 240_000, results: [false, false, false, false] });
    const delays: number[] = [];
    void poller.start();
    for (let i = 0; i < 4; i++) {
      await finish();
      const t = env.timers.pop()!;
      delays.push(t.ms);
      t.fn();
    }
    expect(delays).toEqual([60_000, 120_000, 240_000, 240_000]);
  });
  it("stop() cancels the timer, ignores late results and never polls again", async () => {
    const { env, poller, finish } = make();
    void poller.start();
    poller.stop();
    await finish();
    expect(env.timers).toHaveLength(0);
    expect(poller.isAlive()).toBe(false);
    await poller.start();
    poller.onVisibilityChange();
    expect(env.calls).toBe(1);
  });
  it("both hooks are built on it, with cleanup and the history keeps its data on errors", () => {
    const hooks = read("src/components/server/hooks.ts");
    expect(hooks.match(/createPoller\(/g)).toHaveLength(2);
    expect(hooks.match(/poller\.stop\(\)/g)).toHaveLength(2);
    expect(hooks.match(/removeEventListener\("visibilitychange"/g)).toHaveLength(2);
    const hist = hooks.slice(hooks.indexOf("export function useHistory"), hooks.indexOf("export function useConsole") > 0 ? hooks.indexOf("/** Polls the console") : undefined);
    expect(hist).toContain("setFailed(mine)");
    expect(hist.slice(hist.indexOf("if (!res.ok)"), hist.indexOf("setFailed(null)"))).not.toContain("setData(");
  });
});

describe("lag warning state", () => {
  const limits: LagLimits = { cpuCores: 2, ramMb: 4096, diskMb: 10_240 };
  const sample = (at: number, o: Partial<LagSample> = {}): LagSample => ({ at, status: "RUNNING", tps: 20, cpuPercent: 40, memoryMb: 1000, diskMb: 1000, players: 5, uptimeSec: 900, ...o });
  const run = (n: number, o: (i: number) => Partial<LagSample>, from = 0) => Array.from({ length: n }, (_, i) => sample(T0 + (from + i) * 3000, o(from + i)));

  it("a stale TPS reading does not keep a warning on: TPS stopped being reported", () => {
    const bad = run(11, () => ({ tps: 5 }));
    const on = evaluateLagWarnings(bad, limits);
    expect(on.has("tps")).toBe(true);
    const later = [...bad, ...run(12, () => ({ tps: null }), 11)];
    expect(evaluateLagWarnings(later, limits, on).has("tps")).toBe(false);
    expect(evaluateLagWarnings(later, limits).has("tps")).toBe(false);
  });
  it("dismiss, persistence and re-show after the problem clears", () => {
    let active = evaluateLagWarnings(run(11, () => ({ tps: 5, memoryMb: 3900 })), limits);
    expect(visibleKinds(active, new Set())).toEqual(["tps", "ram"]);
    // dismiss everything visible, and persist it as session storage text
    let dismissed = new Set(visibleKinds(active, new Set()));
    const stored = serializeDismissed(dismissed);
    expect(visibleKinds(active, dismissed)).toEqual([]);
    // reload: read it back; garbage and unknown kinds are ignored
    dismissed = parseDismissed(stored);
    expect([...dismissed].sort()).toEqual(["ram", "tps"]);
    expect(parseDismissed("not json").size).toBe(0);
    expect(parseDismissed('["tps","evil",3]')).toEqual(new Set(["tps"]));
    expect(parseDismissed(null).size).toBe(0);
    // still breaching: stays dismissed
    let prevActive = active;
    active = evaluateLagWarnings(run(11, () => ({ tps: 5, memoryMb: 3900 }), 11), limits, active);
    dismissed = reconcileDismissed(dismissed, prevActive, active);
    expect(visibleKinds(active, dismissed)).toEqual([]);
    // TPS recovers: its dismissal is dropped, RAM stays dismissed
    prevActive = active;
    active = evaluateLagWarnings(run(11, () => ({ tps: 20, memoryMb: 3900 }), 22), limits, active);
    dismissed = reconcileDismissed(dismissed, prevActive, active);
    expect([...dismissed]).toEqual(["ram"]);
    // TPS drops again: shown again
    active = evaluateLagWarnings(run(11, () => ({ tps: 5, memoryMb: 3900 }), 33), limits, active);
    expect(visibleKinds(active, dismissed)).toEqual(["tps"]);
  });
  it("reconcile: a stored dismissal survives mount while the active set is still empty", () => {
    const stored = parseDismissed('["tps","ram"]');
    expect([...reconcileDismissed(stored, new Set(), new Set())].sort()).toEqual(["ram", "tps"]);
    // first judgement arrives: the problem is still there
    expect([...reconcileDismissed(stored, new Set(), new Set(["tps"] as const))].sort()).toEqual(["ram", "tps"]);
  });
  it("reconcile: a server change keeps the new server's dismissals (nothing was active on it yet)", () => {
    const newServer = parseDismissed('["disk"]');
    expect([...reconcileDismissed(newServer, new Set(), new Set())]).toEqual(["disk"]);
  });
  it("reconcile: a kind that was active and then clears is pruned so it can show again", () => {
    const d = new Set(["tps", "ram"] as const);
    expect([...reconcileDismissed(d, new Set(["tps", "ram"] as const), new Set(["ram"] as const))]).toEqual(["ram"]);
    const after = reconcileDismissed(d, new Set(["tps", "ram"] as const), new Set(["ram"] as const));
    expect(visibleKinds(new Set(["tps", "ram"] as const), after)).toEqual(["tps"]);
  });
  it("reconcile: a kind that is still active stays dismissed, and never invents dismissals", () => {
    const d = new Set(["tps"] as const);
    expect([...reconcileDismissed(d, new Set(["tps"] as const), new Set(["tps", "cpu"] as const))]).toEqual(["tps"]);
    expect(reconcileDismissed(new Set(), new Set(["tps"] as const), new Set()).size).toBe(0);
  });
  it("the panel keys the banner by server and the hook never returns another server's readings", () => {
    expect(read("src/components/panel/server-panel.tsx")).toContain("<LagWarning key={server.id}");
    const hooks = read("src/components/server/hooks.ts");
    expect(hooks).toContain("state.id === serverId ? state.list : NO_SAMPLES");
    expect(hooks).toContain("s.id === serverId");
  });
  it("the component reconciles inside the evaluation, never against a stale active set", () => {
    const src = read("src/components/panel/lag-warning.tsx");
    expect(src).toContain("reconcileDismissed(dismissedRef.current, prev, next)");
    expect(src).not.toContain("pruneDismissed");
    const html = renderToStaticMarkup(createElement(I18nProvider, { lang: "en", children: createElement(LagWarningForTest, { history: [] }) }));
    expect(html).toBe("");
  });
});

describe("history route: other kinds of access", () => {
  const call = async (qs = "range=5m") => {
    const { GET } = await import("../src/app/api/servers/[id]/telemetry/history/route");
    return GET(new Request(`http://x/api/servers/s7/telemetry/history?${qs}`), { params: Promise.resolve({ id: "s7" }) });
  };
  beforeEach(() => {
    resetTelemetryHistoryForTests();
    h.user = { id: "u1" };
  });

  it("an archived server returns an empty history and forgets what it had", async () => {
    recordTelemetry("s7", tel(Date.now() - 60_000));
    h.access = { server: { id: "s7", status: "ARCHIVED" }, perms: { owner: true } };
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).points).toEqual([]);
    expect(readSamples("s7")).toEqual([]);
  });
  it("staff and sub-users with any permission set see the same history shape (read-only, like the live route)", async () => {
    for (const perms of [{ staff: true, owner: false }, { staff: false, owner: false, consoleView: false, files: false }]) {
      resetTelemetryHistoryForTests();
      recordTelemetry("s7", tel(Date.now() - 60_000));
      h.access = { server: { id: "s7", status: "RUNNING" }, perms };
      const res = await call("range=24h");
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(Object.keys(body).sort()).toEqual(["from", "memLimitMb", "oldestAt", "points", "range", "sampleCount", "summary", "to"]);
      expect(JSON.stringify(body)).not.toMatch(/perms|owner|staff|email|ip/i);
    }
  });
});
