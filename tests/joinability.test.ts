import { describe, expect, it } from "vitest";
import { buildJoinability, cleanMotd, probeCooldownMs, type JoinabilityRaw } from "@/lib/joinability";
import { connectAddresses } from "@/lib/connect-address";

const base: JoinabilityRaw = {
  edition: "JAVA",
  ip: "130.94.60.160",
  port: 25600,
  tcp: { ok: true, latencyMs: 12 },
  slp: { online: 3, max: 20, version: "Paper 1.21.11", description: "§aWelcome\n to DriftPVP" },
  dns: { fqdn: "mine.driftpvp.fun", aRecords: ["130.94.60.160"], srv: [{ port: 25600, name: "mine.driftpvp.fun" }] },
};
const now = new Date("2026-12-20T10:00:00Z");
const state = (r: ReturnType<typeof buildJoinability>, id: string) => r.items.find((i) => i.id === id)!;

describe("buildJoinability", () => {
  it("all green when everything works", () => {
    const r = buildJoinability(base, { showAddress: true, now });
    expect(r.overall).toBe("ok");
    expect(r.items.map((i) => i.id)).toEqual(["tcp", "dns", "motd", "players", "version"]);
    expect(r.items.every((i) => i.state === "pass")).toBe(true);
    expect(state(r, "tcp").detail).toBe("Connected to 130.94.60.160:25600 in 12 ms");
    expect(state(r, "players").detail).toBe("3 / 20 online");
    expect(state(r, "version").detail).toBe("Paper 1.21.11");
    expect(r.checkedAt).toBe(now.toISOString());
  });
  it("hides the address when the viewer may not see it", () => {
    const r = buildJoinability({ ...base, dns: { ...base.dns, aRecords: ["1.2.3.4"] } }, { showAddress: false, now });
    expect(JSON.stringify(r)).not.toContain("130.94.60.160");
    expect(JSON.stringify(r)).not.toContain("1.2.3.4");
  });
  it("offline server is down with a failing TCP row", () => {
    const r = buildJoinability({ ...base, tcp: { ok: false, latencyMs: null }, slp: null }, { showAddress: true, now });
    expect(r.overall).toBe("down");
    expect(state(r, "tcp").state).toBe("fail");
    expect(state(r, "motd").state).toBe("fail");
  });
  it("TCP up but no SLP answer (still starting) is down with a hint", () => {
    const r = buildJoinability({ ...base, slp: null }, { showAddress: true, now });
    expect(r.overall).toBe("down");
    expect(state(r, "motd").detail).toMatch(/still starting/);
  });
  it("no subdomain skips DNS without failing the overall result", () => {
    const r = buildJoinability({ ...base, dns: { fqdn: null, aRecords: [], srv: [] } }, { showAddress: true, now });
    expect(state(r, "dns")).toMatchObject({ state: "skip", detail: "no subdomain" });
    expect(r.overall).toBe("ok");
  });
  it("DNS: wrong A, missing SRV, wrong SRV port, unresolved", () => {
    const d = (dns: Partial<JoinabilityRaw["dns"]>) => state(buildJoinability({ ...base, dns: { ...base.dns, ...dns } }, { showAddress: true, now }), "dns");
    expect(d({ aRecords: ["9.9.9.9"] })).toMatchObject({ state: "fail" });
    expect(d({ srv: [] })).toMatchObject({ state: "warn" });
    expect(d({ srv: [{ port: 25601, name: "mine.driftpvp.fun" }] })).toMatchObject({ state: "warn" });
    expect(d({ srv: [{ port: 25600, name: "Mine.driftpvp.fun." }] })).toMatchObject({ state: "pass" });
    expect(d({ aRecords: null })).toMatchObject({ state: "fail" });
    expect(d({ aRecords: [] })).toMatchObject({ state: "fail" });
    expect(buildJoinability({ ...base, dns: { ...base.dns, aRecords: ["9.9.9.9"] } }, { showAddress: true, now }).overall).toBe("partial");
  });
  it("slow latency and full server are warnings", () => {
    const r = buildJoinability({ ...base, tcp: { ok: true, latencyMs: 900 }, slp: { ...base.slp!, online: 20 } }, { showAddress: true, now });
    expect(state(r, "tcp").state).toBe("warn");
    expect(state(r, "players").state).toBe("warn");
    expect(r.overall).toBe("partial");
  });
  it("Bedrock skips the Java-only checks", () => {
    const r = buildJoinability({ ...base, edition: "BEDROCK", tcp: null, slp: null }, { showAddress: true, now });
    expect(["tcp", "motd", "players", "version"].every((id) => state(r, id).state === "skip")).toBe(true);
    expect(r.overall).toBe("ok");
  });
  it("no address yet", () => {
    const r = buildJoinability({ ...base, ip: null, port: null, tcp: null, slp: null }, { showAddress: true, now });
    expect(r.overall).toBe("down");
    expect(state(r, "tcp").detail).toMatch(/no address yet/);
  });
  it("cleans MOTDs", () => {
    expect(cleanMotd("a\n\tb   c\u0000")).toBe("a b c");
    expect(cleanMotd("x".repeat(300))).toHaveLength(120);
    expect(state(buildJoinability({ ...base, slp: { ...base.slp!, description: "  " } }, { showAddress: true, now }), "motd").state).toBe("warn");
  });
});

describe("probeCooldownMs", () => {
  it("allows the first probe and throttles within 5 s", () => {
    expect(probeCooldownMs(undefined, 10_000)).toBe(0);
    expect(probeCooldownMs(10_000, 12_000)).toBe(3_000);
    expect(probeCooldownMs(10_000, 15_000)).toBe(0);
  });
});

describe("connectAddresses", () => {
  it("always includes the port and the domain", () => {
    expect(connectAddresses({ subdomain: "Mine", numericIp: "130.94.60.160", port: 25565 }, "driftpvp.fun")).toEqual({ domain: "mine.driftpvp.fun", numeric: "130.94.60.160:25565", masked: false });
  });
  it("flags masked IPs and missing data", () => {
    expect(connectAddresses({ subdomain: null, numericIp: "***.***.***.***", port: 25600 }, "driftpvp.fun")).toMatchObject({ domain: null, masked: true });
    expect(connectAddresses({ subdomain: null, numericIp: null, port: null }, "x.y")).toEqual({ domain: null, numeric: null, masked: false });
  });
});
