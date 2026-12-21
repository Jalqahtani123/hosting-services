import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  CATALOG_TTL_MS, REFRESH_COOLDOWN_MS, STATIC_NOTE, catalogIncludes, compareVersionIds, defaultVersionOf, describeVersionChange, filterVersions, neoForgeMcVersion,
  parseFabricGame, parseFillBuilds, parseFillProject, parseForgePromos, parseMojangManifest, parseNeoForge, parsePurpur, parsePurpurBuilds, parseVelocity,
  resolveCached, staticVersions, type CacheIo, type CacheRow,
} from "@/lib/version-catalog-core";

// Recorded (trimmed) real responses: see tests/fixtures/version-catalog
const fx = (n: string) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/version-catalog", n), "utf8"));

describe("upstream parsers (recorded fixtures)", () => {
  it("Mojang: maps release / snapshot / old_beta / old_alpha to channels and keeps the package url", () => {
    const v = parseMojangManifest(fx("mojang.json"));
    const by = Object.fromEntries(v.map((x) => [x.id, x.channel]));
    expect(by["26.4.1"]).toBe("stable");
    expect(by["26.4.1-rc-4"]).toBe("snapshot");
    expect(by["24w14a"]).toBe("snapshot");
    expect(by["b1.7.3"]).toBe("old");
    expect(by["rd-132211"]).toBe("old");
    expect(v.find((x) => x.id === "1.21.11")?.pkg).toMatch(/^https:\/\/piston-meta\.mojang\.com\//);
    expect(() => parseMojangManifest({})).toThrow();
  });

  it("PaperMC fill v3: flattens version groups, newest first, rc / pre are snapshots", () => {
    const paper = parseFillProject(fx("fill-projects.json"), "paper");
    expect(paper[0]).toEqual({ id: "26.4.1", channel: "stable" });
    expect(paper.find((v) => v.id === "26.4-rc-2")?.channel).toBe("snapshot");
    expect(paper.map((v) => v.id)).toEqual([...paper.map((v) => v.id)].sort(compareVersionIds));
    expect(() => parseFillProject(fx("fill-projects.json"), "nope")).toThrow();
  });

  it("fill builds: STABLE/BETA/ALPHA channels and numeric ids", () => {
    const b = parseFillBuilds(fx("fill-builds.json"));
    expect(b[0]).toMatchObject({ id: "133", channel: "stable" });
    expect(b.length).toBe(3);
    expect(() => parseFillBuilds({})).toThrow();
  });

  it("Velocity (fill): -SNAPSHOT lines are snapshots, plain releases are stable", () => {
    const v = parseVelocity(fx("fill-projects.json"));
    expect(v.find((x) => x.id === "3.5.1")?.channel).toBe("stable");
    expect(v.find((x) => x.id === "3.4.0-SNAPSHOT")?.channel).toBe("snapshot");
  });

  it("Purpur: newest first including the 26.x line; builds newest first", () => {
    const v = parsePurpur(fx("purpur.json"));
    expect(v[0].id).toBe("26.4.1");
    expect(v.at(-1)?.id).toBe("1.14.1");
    expect(parsePurpurBuilds({ builds: { latest: "3", all: ["1", "2", "3"] } }).map((b) => b.id)).toEqual(["3", "2", "1"]);
  });

  it("Fabric meta: stable flag decides the channel", () => {
    const v = parseFabricGame(fx("fabric-game.json"));
    expect(v[0]).toEqual({ id: "26.4.1", channel: "stable" });
    expect(v.find((x) => x.id === "26.4.1-rc-4")?.channel).toBe("snapshot");
  });

  it("Forge promotions: Minecraft versions that have a Forge build", () => {
    const v = parseForgePromos(fx("forge-promos.json"));
    expect(v.map((x) => x.id)).toEqual(["1.21.11", "1.20.1", "1.16.5", "1.12.2", "1.8.9"]);
  });

  it("NeoForge: maps loader versions to Minecraft versions, beta-only lines are experimental", () => {
    expect(neoForgeMcVersion("21.1.3")).toBe("1.21.1");
    expect(neoForgeMcVersion("21.0.5")).toBe("1.21");
    expect(neoForgeMcVersion("21.11.45")).toBe("1.21.11");
    expect(neoForgeMcVersion("26.4.0.14-beta")).toBe("26.4");
    expect(neoForgeMcVersion("26.4.1.2-beta")).toBe("26.4.1");
    expect(neoForgeMcVersion("47.1.106")).toBe("1.20.1");
    expect(neoForgeMcVersion("garbage")).toBeNull();
    const v = parseNeoForge(fx("neoforge.json"));
    const by = Object.fromEntries(v.map((x) => [x.id, x.channel]));
    expect(by["1.21.1"]).toBe("stable");
    expect(by["26.4"]).toBe("snapshot");
    expect(by["1.20.4"]).toBe("snapshot");
  });
});

describe("ordering, filters and defaults", () => {
  it("sorts newest first, pre-releases under their release, weekly snapshots by year/week", () => {
    const ids = ["1.20.4", "1.21", "1.21.11-pre5", "1.21.11", "26.4.1", "24w14a", "24w13a", "1.8.9"];
    expect([...ids].sort(compareVersionIds).filter((x) => !x.includes("w"))).toEqual(["26.4.1", "1.21.11", "1.21.11-pre5", "1.21", "1.20.4", "1.8.9"]);
    expect(compareVersionIds("24w14a", "24w13a")).toBeLessThan(0);
  });

  it("default view is stable only; toggles add snapshots and older versions; search narrows", () => {
    const list = parseMojangManifest(fx("mojang.json"));
    expect(filterVersions(list).every((v) => v.channel === "stable")).toBe(true);
    expect(filterVersions(list, { includeSnapshots: true }).some((v) => v.id === "24w14a")).toBe(true);
    expect(filterVersions(list, { includeSnapshots: true }).some((v) => v.id === "b1.7.3")).toBe(false);
    expect(filterVersions(list, { includeOlder: true }).some((v) => v.id === "b1.7.3")).toBe(true);
    expect(filterVersions(list, { query: "1.20" }).map((v) => v.id)).toEqual(["1.20.4"]);
    expect(defaultVersionOf(list)).toBe("26.4.1");
  });

  it("falls back to the built-in list per software", () => {
    expect(staticVersions("PAPER").some((v) => v.id === "1.21.11")).toBe(true);
    expect(staticVersions("BUNGEECORD").map((v) => v.id)).toEqual(["latest"]);
    expect(catalogIncludes({ versions: staticVersions("PAPER"), state: "static" }, "1.8.9")).toBe(true);
  });

  it("warns about majors and downgrades, never about same-line patches", () => {
    expect(describeVersionChange("1.21.4", "1.21.4").message).toBeNull();
    expect(describeVersionChange("1.21.1", "1.21.4")).toMatchObject({ kind: "upgrade", major: false, message: null });
    const up = describeVersionChange("1.20.4", "1.21.4");
    expect(up).toMatchObject({ kind: "upgrade", major: true });
    expect(up.message).toMatch(/not deleted/);
    const down = describeVersionChange("1.21.4", "1.20.4");
    expect(down).toMatchObject({ kind: "downgrade", major: true });
    expect(down.message).toMatch(/corrupt/);
    expect(describeVersionChange("1.21.4", "1.21.1").kind).toBe("downgrade");
  });
});

describe("cache policy (stale-while-revalidate + fallbacks)", () => {
  type Row = CacheRow<string[]>;
  function memIo(initial?: Row) {
    let row: Row | null = initial ?? null;
    const log: string[] = [];
    const io: CacheIo<string[]> = {
      read: async () => row,
      write: async (_k, payload, _s, at) => { row = { payload, fetchedAt: at, stale: false }; log.push("write"); },
      markStale: async () => { if (row) row = { ...row, stale: true }; log.push("stale"); },
    };
    return { io, log, get row() { return row; } };
  }
  const now = new Date("2026-12-21T12:00:00Z");
  const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);
  const base = { key: "k", source: "s", fallback: () => ["static"], now };

  it("no cache + upstream ok -> live, and the result is stored", async () => {
    const m = memIo();
    const r = await resolveCached({ ...base, io: m.io, fetchLive: async () => ["a"] });
    expect(r).toMatchObject({ data: ["a"], state: "live", note: null });
    expect(m.row?.payload).toEqual(["a"]);
  });

  it("fresh cache is served without touching the network", async () => {
    const m = memIo({ payload: ["c"], fetchedAt: minutesAgo(10), stale: false });
    let calls = 0;
    const r = await resolveCached({ ...base, io: m.io, fetchLive: async () => (calls++, ["new"]) });
    expect(r).toMatchObject({ data: ["c"], state: "cache", note: null });
    expect(calls).toBe(0);
  });

  it("expired cache is served immediately and refreshed in the background", async () => {
    const m = memIo({ payload: ["old"], fetchedAt: new Date(now.getTime() - CATALOG_TTL_MS - 60_000), stale: false });
    const pending: Promise<unknown>[] = [];
    const r = await resolveCached({ ...base, io: m.io, fetchLive: async () => ["new"], schedule: (p) => pending.push(p), lastAttempt: new Map() });
    expect(r.data).toEqual(["old"]);
    await Promise.all(pending);
    expect(m.row?.payload).toEqual(["new"]);
  });

  it("failed background refresh flags the row stale; the next read is labelled", async () => {
    const m = memIo({ payload: ["old"], fetchedAt: new Date(now.getTime() - CATALOG_TTL_MS - 60_000), stale: false });
    const pending: Promise<unknown>[] = [];
    const attempts = new Map<string, number>();
    await resolveCached({ ...base, io: m.io, fetchLive: async () => { throw new Error("down"); }, schedule: (p) => pending.push(p), lastAttempt: attempts });
    await Promise.all(pending);
    expect(m.row?.stale).toBe(true);
    const r = await resolveCached({ ...base, io: m.io, fetchLive: async () => { throw new Error("down"); }, lastAttempt: attempts });
    expect(r.state).toBe("cache");
    expect(r.note).toMatch(/cached .* ago.*unreachable/);
  });

  it("forced refresh with upstream down returns the last cache, labelled", async () => {
    const m = memIo({ payload: ["c"], fetchedAt: minutesAgo(5), stale: false });
    const r = await resolveCached({ ...base, io: m.io, force: true, fetchLive: async () => { throw new Error("down"); }, lastAttempt: new Map() });
    expect(r).toMatchObject({ data: ["c"], state: "cache" });
    expect(r.note).toBe("Showing the list cached 5 min ago: the upstream version list is unreachable right now.");
    expect(m.row?.stale).toBe(true);
  });

  it("no cache + upstream down -> built-in list with a clear label", async () => {
    const r = await resolveCached({ ...base, io: memIo().io, fetchLive: async () => { throw new Error("down"); }, lastAttempt: new Map() });
    expect(r).toMatchObject({ data: ["static"], state: "static", note: STATIC_NOTE });
  });

  it("forced refreshes respect the cooldown", async () => {
    const m = memIo({ payload: ["c"], fetchedAt: minutesAgo(5), stale: false });
    const attempts = new Map([["k", now.getTime() - REFRESH_COOLDOWN_MS / 2]]);
    let calls = 0;
    const r = await resolveCached({ ...base, io: m.io, force: true, fetchLive: async () => (calls++, ["new"]), lastAttempt: attempts });
    expect(calls).toBe(0);
    expect(r.data).toEqual(["c"]);
  });

  it("a broken cache read never blocks: falls through to live", async () => {
    const io: CacheIo<string[]> = { read: async () => { throw new Error("db"); }, write: async () => undefined, markStale: async () => undefined };
    const r = await resolveCached({ ...base, io, fetchLive: async () => ["a"], lastAttempt: new Map() });
    expect(r.state).toBe("live");
  });
});
