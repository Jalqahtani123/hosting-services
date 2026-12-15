import { describe, expect, it } from "vitest";
import { mergeClaims, nextFreeCustomerPort, type PortClaim } from "@/lib/port-scan-core";
import { portPoolConfig } from "@/lib/ports";
import { buildPortEntries, filterPortEntries, isMinecraftOrPanelPort, rangeBarModel, sortPortEntries, splitReservedEntries } from "@/lib/port-table";

const pool = portPoolConfig({});
const claims: PortClaim[] = [
  { port: 25600, protocol: "tcp", source: "database", label: "Alpha", serverId: "a" },
  { port: 19160, protocol: "udp", source: "database", label: "Alpha", serverId: "a" },
  { port: 25601, protocol: "tcp", source: "crafty", label: "Beta", serverId: "b" },
  { port: 25602, protocol: "tcp", source: "database", label: "Gamma", serverId: "c" },
  { port: 25602, protocol: "tcp", source: "docker", label: "rogue", serverId: "z" },
  { port: 19132, protocol: "udp", source: "docker", label: "bedrock-lobby" },
  { port: 25565, protocol: "tcp", source: "crafty", label: "Velocity" },
  { port: 3084, protocol: "tcp", source: "docker", label: "panel" },
  { port: 8096, protocol: "tcp", source: "docker", label: "jellyfin" },
  { port: 80, protocol: "tcp", source: "docker", label: "zimaos-ui" },
];
const rows = mergeClaims(claims, pool);
const info = { a: { name: "Alpha", owner: "Ann", status: "RUNNING" }, b: { name: "Beta", owner: "Bob", status: "STOPPED" }, c: { name: "Gamma", owner: "Cy", status: "RUNNING" } };
const next = nextFreeCustomerPort(rows, pool);

describe("rangeBarModel", () => {
  it("counts used ports per protocol and words the summary", () => {
    const m = rangeBarModel({ rows, pool, next });
    expect(m.tcp).toMatchObject({ start: 25600, end: 25699, used: 3, total: 100, free: 97, pct: 3 });
    expect(m.udp).toMatchObject({ start: 19160, end: 19259, used: 1, total: 100 });
    expect(m.usedLabel).toBe("3 / 100 used");
    expect(m.nextLabel).toBe("Next free: 25603 / Bedrock 19163");
    expect(m.summary).toBe("3 / 100 used • Next free: 25603 / Bedrock 19163");
  });
  it("reports a full pool", () => {
    const m = rangeBarModel({ rows: [], pool, next: null });
    expect(m.nextLabel).toBe("No free port");
    expect(m.tcp.pct).toBe(0);
  });
});

describe("isMinecraftOrPanelPort", () => {
  it("allows 19132-25599 and 3084 only", () => {
    expect([19132, 25599, 25565, 3084].every(isMinecraftOrPanelPort)).toBe(true);
    expect([80, 8096, 19131, 25600, 3085].some(isMinecraftOrPanelPort)).toBe(false);
  });
});

describe("buildPortEntries / splitReservedEntries", () => {
  const entries = buildPortEntries(rows, pool, info);
  it("pairs Java and Bedrock ports and resolves owners", () => {
    const alpha = entries.find((e) => e.port === 25600)!;
    expect(alpha).toMatchObject({ bedrockPort: 19160, server: "Alpha", owner: "Ann", status: "active", serverStatus: "RUNNING" });
    expect(alpha.sources).toEqual(["database"]);
    expect(entries.find((e) => e.port === 25602)!.status).toBe("conflict");
  });
  it("hides non-Minecraft owner containers by default", () => {
    const { primary, other } = splitReservedEntries(entries);
    expect(other.map((e) => e.port).sort((a, b) => a - b)).toEqual([80, 8096]);
    expect(primary.map((e) => e.port)).toEqual(expect.arrayContaining([25600, 25601, 25602, 25565, 3084, 19132]));
    expect(primary.some((e) => e.port === 8096)).toBe(false);
  });
});

describe("filter and sort", () => {
  const entries = buildPortEntries(rows, pool, info);
  it("filters by query, source and status", () => {
    expect(filterPortEntries(entries, { query: "bob" }).map((e) => e.port)).toEqual([25601]);
    expect(filterPortEntries(entries, { query: "19160" }).map((e) => e.port)).toEqual([25600]);
    expect(filterPortEntries(entries, { source: "crafty", zone: "customer" }).map((e) => e.port)).toEqual([25601]);
    expect(filterPortEntries(entries, { status: "conflict" }).map((e) => e.port)).toEqual([25602]);
    expect(filterPortEntries(entries, { zone: "reserved", query: "velocity" }).map((e) => e.port)).toEqual([25565]);
    expect(filterPortEntries(entries, {})).toHaveLength(entries.length);
  });
  it("sorts without mutating", () => {
    const before = entries.map((e) => e.port);
    const desc = sortPortEntries(entries, "port", "desc").map((e) => e.port);
    expect(desc[0]).toBe(25602);
    expect(entries.map((e) => e.port)).toEqual(before);
    expect(sortPortEntries(entries.filter((e) => e.zone === "customer"), "owner", "asc").map((e) => e.owner)).toEqual(["Ann", "Bob", "Cy"]);
  });
});
