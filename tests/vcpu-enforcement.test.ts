import { describe, expect, it } from "vitest";
import { activeProcessorCount, buildConfigPatch, jvmFlagList, patchServerProperties, rewriteJvmFlags, vcpuEnforced } from "@/lib/crafty-payload";
import { vcpuStatus } from "@/lib/vcpu-status";
import { capMaxPlayers, clampMaxPlayers, parseProperties } from "@/lib/properties";
import { ZIMA_POOL_DEFAULTS, zimaPoolUpdates } from "@/lib/node-pool";

describe("Crafty startup command", () => {
  it("adds -XX:ActiveProcessorCount before -jar next to -Xms/-Xmx", () => {
    const cmd = rewriteJvmFlags("java -jar server.jar nogui", 6, { vcpuCount: 3 });
    expect(cmd).toContain("-Xms6G -Xmx6G");
    expect(cmd).toContain("-XX:ActiveProcessorCount=3");
    expect(cmd.indexOf("-XX:ActiveProcessorCount=3")).toBeLessThan(cmd.indexOf("-jar"));
    expect(cmd.indexOf("-Xmx6G")).toBeLessThan(cmd.indexOf("-jar"));
  });
  it("replaces an existing flag instead of duplicating it", () => {
    const cmd = rewriteJvmFlags("java -Xms1G -Xmx1G -XX:ActiveProcessorCount=2 -jar s.jar", 4, { vcpuCount: 6 });
    expect(cmd.match(/ActiveProcessorCount/g)).toHaveLength(1);
    expect(activeProcessorCount(cmd)).toBe(6);
  });
  it("omits the flag when vcpuCount is not set", () => {
    expect(rewriteJvmFlags("java -jar s.jar", 4)).not.toContain("ActiveProcessorCount");
    expect(jvmFlagList(4)).not.toContain("-XX:ActiveProcessorCount=2");
    expect(jvmFlagList(4, 2)).toContain("-XX:ActiveProcessorCount=2");
  });
  it("config patch carries the flag for RAM changes and vCPU-only changes", () => {
    const p = buildConfigPatch({ execution_command: "java -Xms1G -Xmx1G -jar server.jar" }, { ramGb: 6, vcpuCount: 4 });
    expect(String(p.execution_command)).toContain("-XX:ActiveProcessorCount=4");
    const q = buildConfigPatch({ execution_command: "java -Xms6G -Xmx6G -jar server.jar" }, { vcpuCount: 2 });
    expect(String(q.execution_command)).toContain("-Xmx6G");
    expect(String(q.execution_command)).toContain("-XX:ActiveProcessorCount=2");
  });
  it("writes max-players into server.properties", () => {
    expect(parseProperties(patchServerProperties("max-players=20\n", { maxPlayers: 40 }))["max-players"]).toBe("40");
  });
});

describe("vcpuEnforced", () => {
  it("is true only when the flag matches the vCPU count", () => {
    expect(vcpuEnforced("java -Xmx4G -XX:ActiveProcessorCount=3 -jar s.jar", 3)).toBe(true);
    expect(vcpuEnforced("java -Xmx4G -XX:ActiveProcessorCount=2 -jar s.jar", 3)).toBe(false);
    expect(vcpuEnforced("java -Xmx4G -jar s.jar", 3)).toBe(false);
    expect(vcpuEnforced(null, 3)).toBe(false);
    expect(vcpuEnforced("java -XX:ActiveProcessorCount=3 -jar s.jar", null)).toBe(false);
    expect(vcpuEnforced("java -XX:ActiveProcessorCount=30 -jar s.jar", 3)).toBe(false);
  });
  it("vcpuStatus maps backends to badges", () => {
    const base = { vcpuCount: 3, cpuCores: 2 };
    expect(vcpuStatus({ ...base, provisioner: "CRAFTY", craftyCommand: "java -XX:ActiveProcessorCount=3 -jar s.jar" })).toEqual({ state: "enforced", vcpu: 3 });
    expect(vcpuStatus({ ...base, provisioner: "CRAFTY", craftyCommand: "java -jar s.jar" })).toEqual({ state: "not-enforced", vcpu: 3 });
    expect(vcpuStatus({ ...base, provisioner: "CRAFTY", craftyCommand: null })).toEqual({ state: "unknown" });
    expect(vcpuStatus({ vcpuCount: null, cpuCores: 2, provisioner: "DOCKER" })).toEqual({ state: "enforced", vcpu: 2 });
    expect(vcpuStatus({ ...base, provisioner: "MOCK" })).toEqual({ state: "unknown" });
  });
});

describe("max-players clamp", () => {
  it("never exceeds the server's cap", () => {
    expect(clampMaxPlayers(500, 40)).toBe(40);
    expect(clampMaxPlayers("25", 40)).toBe(25);
    expect(clampMaxPlayers(0, 40)).toBe(1);
    expect(clampMaxPlayers("abc", 40)).toBe(1);
    expect(clampMaxPlayers(900, null)).toBe(500);
  });
  it("capMaxPlayers clamps only max-players and only when a cap exists", () => {
    expect(capMaxPlayers({ "max-players": "200", motd: "x" }, 40)).toEqual({ "max-players": "40", motd: "x" });
    expect(capMaxPlayers({ motd: "x" }, 40)).toEqual({ motd: "x" });
    expect(capMaxPlayers({ "max-players": "200" }, null)).toEqual({ "max-players": "200" });
  });
});

describe("ZimaOS node pool defaults", () => {
  it("fills unset values and old defaults", () => {
    expect(zimaPoolUpdates({ maxRamGb: 32, maxVcpu: null })).toEqual({ maxRamGb: ZIMA_POOL_DEFAULTS.maxRamGb, maxVcpu: 12 });
    expect(zimaPoolUpdates({ maxRamGb: 24, maxVcpu: null })).toEqual({ maxVcpu: 12 });
  });
  it("never overwrites admin-chosen values", () => {
    expect(zimaPoolUpdates({ maxRamGb: 20, maxVcpu: 8 })).toEqual({});
    expect(zimaPoolUpdates({ maxRamGb: 24, maxVcpu: 12 })).toEqual({});
  });
});
