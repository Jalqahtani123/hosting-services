import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { workingSetBytes, workingSetMb } from "@/lib/mem-stats";
import { COLOR_CODES, insertCode } from "@/lib/motd";
import { isRconNoise, isSystemNoise } from "@/lib/console-filter";
import { MIN_SELLABLE_SLOTS, computeCapacity, computeSpots, effectiveCapacity, pickNode, sellableLimit, type NodeCapacity } from "@/lib/capacity-math";
import { analyzeLag, type LagInput } from "@/lib/lag";
import { DICT, translate } from "@/lib/i18n-dict";

const GB = 1024 * 1024 * 1024;
const MB = 1024 * 1024;
const PANEL = "src/components/panel";

const read = (p: string) => readFileSync(p, "utf8");

describe("mem-stats: working set excludes page cache", () => {
  it("subtracts cgroup v2 inactive_file from usage", () => {
    expect(workingSetBytes({ usage: 3 * GB, stats: { inactive_file: 1 * GB } })).toBe(2 * GB);
  });
  it("falls back to cgroup v1 total_inactive_file", () => {
    expect(workingSetBytes({ usage: 2 * GB, stats: { total_inactive_file: 0.5 * GB } })).toBe(1.5 * GB);
  });
  it("falls back to the older cache field when no inactive field exists", () => {
    expect(workingSetBytes({ usage: 3 * GB, stats: { cache: 1 * GB } })).toBe(2 * GB);
  });
  it("prefers inactive_file over the other fields", () => {
    expect(workingSetBytes({ usage: 3 * GB, stats: { inactive_file: 1 * GB, total_inactive_file: 0.5 * GB, cache: 0.25 * GB } })).toBe(2 * GB);
  });
  it("workingSetMb reports megabytes of the working set", () => {
    expect(workingSetMb({ usage: 2 * GB, stats: { inactive_file: 1 * GB } }, 5)).toBe(1024);
  });
  it("never exceeds the purchased RAM (5 GB => 5120 MB even when usage is 6 GB)", () => {
    expect(workingSetMb({ usage: 6 * GB }, 5)).toBe(5120);
    expect(workingSetMb({ usage: 6 * GB, stats: { inactive_file: 0 } }, 5)).toBe(5120);
  });
  it("an idle server with 1.9 GB usage and 1.5 GB inactive_file stays far below its allocation", () => {
    const mb = workingSetMb({ usage: 1.9 * GB, stats: { inactive_file: 1.5 * GB } }, 5);
    expect(mb).toBeLessThan(0.25 * 5120);
    expect(mb).toBeGreaterThan(0);
  });
  it("missing stats return 0", () => {
    expect(workingSetBytes(undefined)).toBe(0);
    expect(workingSetMb(undefined, 5)).toBe(0);
    expect(workingSetMb({}, 5)).toBe(0);
  });
  it("is never negative when cache exceeds usage", () => {
    expect(workingSetBytes({ usage: 100, stats: { inactive_file: 500 } })).toBe(0);
    expect(workingSetMb({ usage: 1 * MB, stats: { inactive_file: 4 * MB } }, 5)).toBe(0);
  });
});

describe("vCPU display", () => {
  it("3 vCPU yields a 300% ceiling and the label cites the vCPU count", () => {
    const src = read(`${PANEL}/header-summary.tsx`);
    expect(src).toContain("const cpuMax = limits.cpuCores * 100;");
    expect(src).toContain('<bdi dir="ltr">{cpuMax}% ({limits.cpuCores} vCPU)</bdi>');
    expect(3 * 100).toBe(300);
  });
  it("the server page passes vcpuCount ?? cpuCores as cpuCores", () => {
    expect(read("src/app/dashboard/servers/[id]/page.tsx")).toContain("cpuCores: server.vcpuCount ?? server.cpuCores,");
  });
  it("the dashboard main page passes vcpuCount ?? cpuCores as cpuCores", () => {
    expect(read("src/app/dashboard/(main)/page.tsx")).toContain("cpuCores: s.vcpuCount ?? s.cpuCores,");
  });
});

describe("MOTD insertCode", () => {
  it("inserts at the cursor and returns caret after the code", () => {
    expect(insertCode("hello", "&a", 2, 2)).toEqual({ value: "he&allo", caret: 4 });
  });
  it("replaces the selected range", () => {
    expect(insertCode("hello world", "&l", 0, 5)).toEqual({ value: "&l world", caret: 2 });
  });
  it("a null cursor inserts at the beginning of the line, never the end", () => {
    const r = insertCode("hello", "&a", null);
    expect(r).toEqual({ value: "&ahello", caret: 2 });
    expect(r.value.startsWith("&a")).toBe(true);
  });
  it("clamps an out-of-range cursor to the line bounds", () => {
    expect(insertCode("abc", "&a", 99)).toEqual({ value: "abc&a", caret: 5 });
    expect(insertCode("abc", "&a", -5)).toEqual({ value: "&aabc", caret: 2 });
  });
  it("clamps an out-of-range selection end", () => {
    expect(insertCode("abc", "&a", 1, 99)).toEqual({ value: "a&a", caret: 3 });
  });
  it("motd-studio uses insertCode and keeps focus on color and format buttons", () => {
    const src = read(`${PANEL}/motd-studio.tsx`);
    expect(src).toContain("insertCode(");
    const colorLine = src.split("\n").find((l) => l.includes("style={{ background: c.hex }}"));
    expect(colorLine).toBeDefined();
    expect(colorLine).toContain("onMouseDown={(e) => e.preventDefault()}");
    const formatLine = src.split("\n").find((l) => l.includes("onClick={() => insert(`&${f.code}`)}"));
    expect(formatLine).toContain("onMouseDown={(e) => e.preventDefault()}");
    expect(COLOR_CODES).toHaveLength(16);
  });
});

describe("toast de-duplication", () => {
  it("contains a 1500 ms recent-key guard", () => {
    const src = read("src/components/ui/toast.tsx");
    expect(src).toContain("useRef(new Map<string, number>())");
    expect(src).toMatch(/recent\.current\.get\(key\)[^\n]*<\s*1500/);
  });
});

describe("console noise filter", () => {
  const noise = [
    "[12:00:01] [Server thread/INFO]: Starting GS4 status listener",
    "[12:00:01] [Server thread/INFO]: Thread Query Listener started",
    "[12:00:01] [Server thread/INFO]: Starting remote control listener",
    "[12:00:01] [Server thread/INFO]: Thread RCON Listener started",
    "[12:00:01] [Server thread/INFO]: RCON running on 0.0.0.0:25575",
    "[12:00:01] [Server thread/INFO]: You are 3 versions behind",
    "[12:00:01] [Server thread/INFO]: You are 1 release behind",
    "[12:00:01] [Server thread/INFO]: Thread RCON Client /127.0.0.1 started",
    "[12:00:01] [Server thread/INFO]: Thread RCON Client /127.0.0.1 shutting down",
  ];
  it.each(noise)("hides system noise: %s", (line) => {
    expect(isSystemNoise(line)).toBe(true);
  });
  it("RCON client lines are also recognised by isRconNoise", () => {
    expect(isRconNoise("Thread RCON Client /127.0.0.1 started")).toBe(true);
  });
  it("keeps ordinary server output visible", () => {
    expect(isSystemNoise('[12:00:02] [Server thread/INFO]: Done (3.2s)! For help, type "help"')).toBe(false);
    expect(isSystemNoise("[12:00:03] [Server thread/INFO]: <Steve> hello")).toBe(false);
    expect(isSystemNoise("<Steve> hello")).toBe(false);
  });
  it("console-pro gates system noise behind the raw-logs toggle", () => {
    const src = read(`${PANEL}/console-pro.tsx`);
    expect(src).toContain('data-testid="console-raw-toggle"');
    expect(src).toContain("isSystemNoise");
    expect(src).toMatch(/rawSystem\s*\|\|\s*!isSystemNoise\(l\.text\)/);
  });
});

describe("capacity: sellable limit", () => {
  it("10 is the default for new nodes and the host", () => {
    expect(MIN_SELLABLE_SLOTS).toBe(10);
    expect(sellableLimit(undefined)).toBe(10);
    expect(sellableLimit(null)).toBe(10);
    expect(sellableLimit(Number.NaN)).toBe(10);
  });
  it("explicit admin limits are respected, including 1 to 9", () => {
    for (let n = 1; n <= 9; n++) expect(sellableLimit(n)).toBe(n);
    expect(sellableLimit(25)).toBe(25);
  });
  it("0 keeps sales paused", () => {
    expect(sellableLimit(0)).toBe(0);
  });
  it("an explicit cap of 1 with one used server leaves no spots", () => {
    const max = sellableLimit(1);
    const spots = computeSpots(max, 1);
    expect(spots.remaining).toBe(0);
    const global = computeCapacity(max, 24, [{ ramGb: 5 }]);
    const node: NodeCapacity = { id: "n1", name: "node-1", status: "ONLINE", maxSlots: 10, maxRamGb: 24, usedSlots: 1, usedRamGb: 5, remainingSlots: 9, remainingRamGb: 19 };
    expect(effectiveCapacity(global, [node], spots).outOfStock).toBe(true);
  });
});

describe("capacity: node placement", () => {
  const node: NodeCapacity = { id: "n1", name: "node-1", status: "ONLINE", maxSlots: 10, maxRamGb: 24, usedSlots: 1, usedRamGb: 5, remainingSlots: 9, remainingRamGb: 19 };
  it("an 8 GB order fits on a 24 GB node with one 5 GB server", () => {
    expect(pickNode([node], 8)?.id).toBe("n1");
    const eff = effectiveCapacity(computeCapacity(10, 24, [{ ramGb: 5 }]), [node], computeSpots(10, 1));
    expect(eff.remainingSlots).toBeGreaterThan(0);
    expect(eff.outOfStock).toBe(false);
  });
  it("a request larger than free RAM does not fit", () => {
    expect(pickNode([node], 20)).toBeNull();
  });
  it("exhausted node RAM means out of stock", () => {
    const full: NodeCapacity = { ...node, usedRamGb: 24, remainingRamGb: 0 };
    const eff = effectiveCapacity(computeCapacity(10, 24, [{ ramGb: 24 }]), [full], computeSpots(10, 1));
    expect(eff.outOfStock).toBe(true);
  });
});

describe("panel layout structure", () => {
  it("server-panel does not import or render RightSidebar, and right-sidebar.tsx is gone", () => {
    expect(read(`${PANEL}/server-panel.tsx`)).not.toMatch(/RightSidebar/);
    expect(existsSync(`${PANEL}/right-sidebar.tsx`)).toBe(false);
  });
  it("card titles and the Test connection button live only in connect-card.tsx", () => {
    const offenders = readdirSync(PANEL)
      .filter((f) => f.endsWith(".tsx") && f !== "connect-card.tsx")
      .filter((f) => /Players online|title="Server tools"|Test connection/.test(read(`${PANEL}/${f}`)));
    expect(offenders).toEqual([]);
  });
  it("how-to-join still renders ConnectAddresses with withTest", () => {
    expect(read(`${PANEL}/how-to-join.tsx`)).toMatch(/<ConnectAddresses[^>]*withTest/);
  });
  it("header.tsx has no Java Runtime control", () => {
    const src = read(`${PANEL}/header.tsx`);
    expect(src).not.toContain("Java Runtime");
    expect(src).not.toContain("setJavaVersion");
  });
  it("resources.tsx has only the network metric, no Memory/Disk/TPS labels", () => {
    const src = read(`${PANEL}/resources.tsx`);
    expect(src).toContain('t("panel.net.title")');
    expect(read("src/lib/i18n-app-panel.ts")).toContain("Network traffic");
    expect(src).not.toMatch(/["'>](Memory|Disk|TPS)["'<]/);
  });
});

describe("connect address: subdomains coming soon", () => {
  it("includes the numeric address when given", () => {
    expect(translate("en", "panel.tools.dom.soon", { via: "203.0.113.5:25565" })).toContain("203.0.113.5:25565");
  });
  it("falls back to a sensible sentence when the numeric address is null", () => {
    const s = translate("en", "panel.tools.dom.soon", { via: DICT["panel.tools.dom.soonFallback"].en });
    expect(s).toContain("Custom subdomains coming soon");
    expect(s).toContain("your IP and port");
    expect(s).not.toContain("null");
  });
  it("domain-card shows the coming-soon note only when dnsAutomation === false", () => {
    const src = read(`${PANEL}/domain-card.tsx`);
    expect(src).toContain('data-testid="domain-coming-soon"');
    expect(src).toMatch(/server\.dnsAutomation === false\s*\?/);
  });
});

describe("lag analysis: RAM reading", () => {
  const base: LagInput = {
    tpsAvg: 20,
    tpsMin: 19.8,
    ramPct: 50,
    cpuPct: 10,
    cpuCores: 2,
    ramGb: 5,
    viewDistance: 10,
    simulationDistance: 6,
    maxPlayers: 10,
    players: 0,
    plugins: 3,
    software: "PAPER",
    jvmPreset: "AIKAR",
    crashes24h: 0,
    oom24h: 0,
    worldMb: 100,
  };
  it.each([100, 140])("an idle server at ramPct %i does not report RAM as almost full", (ramPct) => {
    const r = analyzeLag({ ...base, ramPct, players: 0, tpsAvg: 20 });
    expect(r.findings.some((f) => /RAM is almost full/.test(f.title))).toBe(false);
    const reserved = r.findings.find((f) => /Memory reserved by Java/.test(f.title));
    expect(reserved?.title).toBe("Memory reserved by Java (100%)");
    expect(r.findings.some((f) => f.title.includes("140%"))).toBe(false);
  });
  it("a busy server at ramPct 95 reports RAM almost full as bad", () => {
    const r = analyzeLag({ ...base, ramPct: 95, players: 10 });
    const f = r.findings.find((x) => x.title === "RAM is almost full (95%)");
    expect(f).toBeDefined();
    expect(f?.severity).toBe("bad");
  });
});
