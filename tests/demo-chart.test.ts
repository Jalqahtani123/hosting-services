import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DemoPanel } from "@/components/demo/demo-panel";
import { MAX_SERIES_POINTS, SERIES_POINTS, pushPhase, sampleNet, sampleSeries, type DemoPhase } from "@/lib/demo-sim";

const read = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");
const online: DemoPhase[] = [{ state: "ONLINE", from: 0 }];

describe("demo console chart series", () => {
  it("is deterministic and has the requested, bounded length", () => {
    expect(sampleSeries(online, 40)).toEqual(sampleSeries(online, 40));
    expect(sampleSeries(online, 40).cpu).toHaveLength(SERIES_POINTS);
    expect(sampleSeries(online, 40, 10).net).toHaveLength(10);
    expect(sampleSeries(online, 40, 10_000).cpu).toHaveLength(MAX_SERIES_POINTS);
    expect(sampleSeries(online, 40, 0).cpu).toHaveLength(2);
    expect(sampleSeries(online, 40, Number.NaN).cpu).toHaveLength(2);
  });
  it("scrolls: one tick later the window is shifted by one point", () => {
    const a = sampleSeries(online, 100);
    const b = sampleSeries(online, 101);
    expect(b.cpu.slice(0, -1)).toEqual(a.cpu.slice(1));
    expect(b.net.slice(0, -1)).toEqual(a.net.slice(1));
  });
  it("keeps CPU within 0-100 and network traffic non-negative, also at negative ticks", () => {
    for (const tick of [-200, 0, 1, 59, 500, 100_000]) {
      const s = sampleSeries(online, tick);
      for (const v of s.cpu) expect(v >= 0 && v <= 100 && Number.isFinite(v)).toBe(true);
      for (const v of s.net) expect(v >= 0 && Number.isFinite(v)).toBe(true);
    }
  });
  it("a crash drops the series to zero from the crash tick on and a restart brings it back", () => {
    const phases: DemoPhase[] = [{ state: "ONLINE", from: 0 }, { state: "CRASHED", from: 50 }, { state: "STARTING", from: 55 }, { state: "ONLINE", from: 58 }];
    const crashed = sampleSeries(phases.slice(0, 2), 53, 10);
    expect(crashed.cpu.slice(-4)).toEqual([0, 0, 0, 0]);
    expect(crashed.net.slice(-4)).toEqual([0, 0, 0, 0]);
    expect(crashed.cpu[0]).toBeGreaterThan(0);
    const back = sampleSeries(phases, 60, 10);
    expect(back.cpu[0]).toBe(0); // tick 51 is still crashed
    expect(back.cpu[5]).toBeGreaterThan(50); // tick 56 is starting: busy
    expect(back.cpu[9]).toBeGreaterThan(0);
    expect(sampleNet("CRASHED", 7)).toBe(0);
  });
  it("pruning by window keeps old healthy history correct after many crash/fix cycles", () => {
    let phases: DemoPhase[] = [{ state: "ONLINE", from: 0 }];
    let tick = 0;
    for (let i = 0; i < 4; i++) {
      tick += 3;
      phases = pushPhase(phases, "CRASHED", tick);
      tick += 2;
      phases = pushPhase(phases, "STARTING", tick);
      tick += 2;
      phases = pushPhase(phases, "ONLINE", tick);
    }
    expect(phases.length).toBeGreaterThan(8); // more than 8 transitions, all inside the window
    const s = sampleSeries(phases, tick, SERIES_POINTS);
    const first = tick - (SERIES_POINTS - 1);
    expect(first).toBeLessThan(0); // the window still reaches back before the first crash
    const ref = sampleSeries([{ state: "ONLINE", from: 0 }], tick, SERIES_POINTS);
    expect(s.cpu[0]).toBe(ref.cpu[0]); // oldest point is still the healthy ONLINE state, not STARTING
    expect(s.cpu[0]).toBeLessThan(60);
  });
  it("pruning drops phases older than the window but keeps the one in force at its edge, and is capped", () => {
    let phases: DemoPhase[] = [{ state: "ONLINE", from: 0 }];
    phases = pushPhase(phases, "CRASHED", 10);
    phases = pushPhase(phases, "ONLINE", 500);
    expect(phases).toEqual([{ state: "CRASHED", from: 10 }, { state: "ONLINE", from: 500 }]);
    let many: DemoPhase[] = [];
    for (let i = 0; i < 300; i++) many = pushPhase(many, i % 2 ? "ONLINE" : "CRASHED", i);
    expect(many.length).toBeLessThanOrEqual(64);
  });
  it("uses no clock and no random source", () => {
    expect(read("src/lib/demo-sim.ts")).not.toMatch(/Date\.now|new Date|Math\.random|performance\.now/);
    for (const f of ["src/components/demo/demo-chart.tsx", "src/components/charts.tsx"]) expect(read(f), f).not.toMatch(/Date\.now|new Date|Math\.random|performance\.now|fetch\(|localStorage|@\/actions|use server/);
  });
});

describe("demo console chart card", () => {
  const html = (lang: "en" | "ar") => renderToStaticMarkup(createElement(DemoPanel, { lang }));
  it("renders in the console tab with the real card's classes, labelled values and no raw keys", () => {
    const h = html("en");
    expect(h.match(/data-testid="demo-chart"/g)).toHaveLength(1);
    expect(h).toContain("rounded-2xl border border-border-subtle bg-bg-surface p-4");
    expect(h).toMatch(/data-testid="demo-chart-cpu"[^>]*>\d+%/);
    expect(h).toMatch(/data-testid="demo-chart-net"[^>]*>[\d.]+ KB\/s/);
    expect(h).toMatch(/role="img" aria-label="CPU usage: \d+%"/);
    expect(h).toMatch(/role="img" aria-label="Network traffic: [\d.]+ KB\/s"/);
    expect(h).toContain("Resource usage");
    expect(h).not.toMatch(/demo\.chart\./);
  });
  it("is Arabic in Arabic, with the numbers kept left-to-right", () => {
    const h = html("ar");
    expect(h).toContain("استهلاك الموارد");
    expect(h).toMatch(/dir="ltr"[^>]*aria-hidden="true"[^>]*data-testid="demo-chart-cpu"/);
    expect(h).not.toMatch(/demo\.chart\./);
  });
  it("the panel feeds it from the series helper, behind the console and above the doctor", () => {
    const src = read("src/components/demo/demo-panel.tsx");
    expect(src).toContain("sampleSeries(phases, tick)");
    expect(src.indexOf("<DemoChart")).toBeGreaterThan(src.indexOf('data-testid="demo-console"'));
    expect(src.indexOf("<DemoChart")).toBeLessThan(src.indexOf("<DoctorSection"));
    expect(src.match(/useState\(/g)?.length).toBeGreaterThan(1);
    expect(src.slice(src.indexOf("export function DemoPanel")).match(/useState\(/g)).toHaveLength(1);
  });
});
