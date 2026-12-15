import { describe, expect, it } from "vitest";
import {
  buildConfigPatch,
  buildCreatePayload,
  craftyRelPath,
  craftyServerName,
  craftySoftwareType,
  guardName,
  guardPath,
  joinGuarded,
  normalizeBackups,
  normalizeFileList,
  normalizeStats,
  parseNewServerId,
  patchServerProperties,
  rewriteJvmFlags,
  toCraftyPowerAction,
} from "@/lib/crafty-payload";

const base = { serverId: "abcdef1234567890", name: "My SMP", subdomain: "mysmp", port: 25600, bedrockPort: 19160, ramGb: 6, software: "PAPER", version: "1.21.4" };

describe("Crafty creation payload", () => {
  it("builds the documented new-server schema for the first pool port", () => {
    const p = buildCreatePayload(base);
    expect(p).toEqual({
      name: "cust_abcdef12_mysmp",
      monitoring_type: "minecraft_java",
      minecraft_java_monitoring_data: { host: "127.0.0.1", port: 25600 },
      create_type: "minecraft_java",
      minecraft_java_create_data: {
        create_type: "download_jar",
        download_jar_create_data: { category: "mc_java", type: "paper", version: "1.21.4", mem_min: 6, mem_max: 6, server_properties_port: 25600, agree_to_eula: true },
      },
    });
  });
  it("uses the port in the name when there is no subdomain, and the last pool port", () => {
    expect(craftyServerName("abcdef1234567890", null, 25699)).toBe("cust_abcdef12_25699");
    const p = buildCreatePayload({ ...base, subdomain: null, port: 25699, bedrockPort: 19259, software: "PURPUR" });
    expect(p.name).toBe("cust_abcdef12_25699");
    expect(p.minecraft_java_monitoring_data.port).toBe(25699);
    expect(p.minecraft_java_create_data.download_jar_create_data.type).toBe("purpur");
  });
  it("lowercases supported software and rejects the rest", () => {
    for (const s of ["PAPER", "PURPUR", "VANILLA", "FABRIC", "FORGE"]) expect(craftySoftwareType(s)).toBe(s.toLowerCase());
    expect(() => craftySoftwareType("BEDROCK")).toThrow(/cannot be created/);
    expect(() => craftySoftwareType("VELOCITY")).toThrow();
  });
  it("reads the new server id from any known key", () => {
    expect(parseNewServerId({ new_server_id: "a" })).toBe("a");
    expect(parseNewServerId({ new_server_uuid: "b" })).toBe("b");
    expect(parseNewServerId({ server_id: "c" })).toBe("c");
    expect(parseNewServerId({})).toBeNull();
    expect(parseNewServerId(null)).toBeNull();
  });
  it("maps power actions", () => {
    expect(toCraftyPowerAction("start")).toBe("start_server");
    expect(toCraftyPowerAction("kill_server")).toBe("kill_server");
    expect(() => toCraftyPowerAction("explode")).toThrow();
  });
});

describe("JVM flag rewrite", () => {
  it("replaces existing -Xms/-Xmx and keeps the rest", () => {
    const out = rewriteJvmFlags("java -Xms1G -Xmx2G -XX:+UseG1GC -jar server.jar nogui", 8);
    expect(out).toContain("-Xms8G");
    expect(out).toContain("-Xmx8G");
    expect(out).not.toContain("-Xmx2G");
    expect(out).toContain("-jar server.jar nogui");
    expect(out.match(/-Xmx/g)).toHaveLength(1);
    expect(out).not.toContain("-Aikar"); // G1 already present: no flag duplication
    expect(out.match(/UseG1GC/g)).toHaveLength(1);
  });
  it("injects heap + Aikar flags when missing", () => {
    const out = rewriteJvmFlags("java -jar server.jar nogui", 4);
    expect(out.startsWith("java -Xms4G -Xmx4G")).toBe(true);
    expect(out).toContain("-XX:+UseG1GC");
    expect(out).toContain("-Daikars.new.flags=true");
    expect(out.endsWith("-jar server.jar nogui")).toBe(true);
  });
  it("handles megabyte values and empty commands", () => {
    expect(rewriteJvmFlags("java -Xmx512M -Xms512M -jar s.jar", 2)).toMatch(/-Xms2G .*-Xmx2G|-Xmx2G .*-Xms2G/);
    expect(rewriteJvmFlags("", 3)).toContain("-Xmx3G");
  });
  it("builds a config patch for ram and port, and validates the port", () => {
    const patch = buildConfigPatch({ execution_command: "java -Xms1G -Xmx1G -jar server.jar" }, { ramGb: 6, port: 25607 });
    expect(patch.server_port).toBe(25607);
    expect(String(patch.execution_command)).toContain("-Xmx6G");
    expect(buildConfigPatch({}, {})).toEqual({});
    expect(() => buildConfigPatch({}, { port: 70000 })).toThrow();
  });
  it("rewrites server.properties ports", () => {
    const out = patchServerProperties("motd=Hi\nserver-port=25565\n", { port: 25601 });
    expect(out).toContain("server-port=25601");
    expect(out).toContain("query.port=25601");
    expect(out).toContain("motd=Hi");
  });
});

describe("Crafty stats normalization", () => {
  it("normalizes a running server", () => {
    const now = Date.parse("2025-01-01T01:00:00Z");
    const s = normalizeStats(
      { execution_command: "java -Xmx6G -jar s.jar" },
      { running: true, cpu: 12.34, mem: "1.5GB", mem_percent: 25, online: 2, max: 50, players: "['Steve', 'Alex']", version: "Paper 1.21.4", started: "2025-01-01 00:00:00" },
      now,
    );
    expect(s).toEqual({ running: true, cpuPercent: 12.3, memUsedMb: 1536, memMaxMb: 6144, onlinePlayers: 2, maxPlayers: 50, playerList: ["Steve", "Alex"], version: "Paper 1.21.4", uptimeSeconds: 3600 });
  });
  it("is safe for stopped / missing stats", () => {
    const s = normalizeStats(null, { running: false, players: "[]", mem: "0", started: "False" });
    expect(s).toMatchObject({ running: false, memUsedMb: 0, onlinePlayers: 0, playerList: [], uptimeSeconds: 0 });
    expect(normalizeStats(null, null).running).toBe(false);
  });
  it("derives max memory from the percentage when no -Xmx is known", () => {
    expect(normalizeStats({}, { running: true, mem: "512MB", mem_percent: 50 }).memMaxMb).toBe(1024);
  });
});

describe("path guard", () => {
  it("normalizes safe paths", () => {
    expect(guardPath("/a/b/x/c")).toBe("/a/b/x/c");
    expect(guardPath("")).toBe("/");
    expect(guardPath("plugins//Essentials/./config.yml")).toBe("/plugins/Essentials/config.yml");
    expect(craftyRelPath("/server.properties")).toBe("server.properties");
    expect(craftyRelPath("/")).toBe("");
  });
  it("rejects traversal, NUL bytes and drive escapes", () => {
    for (const bad of ["../etc/passwd", "/a/../../b", "a/..", "..\\win", "/x\0y", "C:\\Windows"]) expect(() => guardPath(bad), bad).toThrow();
  });
  it("guards names and joins", () => {
    expect(guardName("a/b/world.zip")).toBe("world.zip");
    expect(() => guardName("..")).toThrow();
    expect(() => guardName("")).toThrow();
    expect(joinGuarded("/plugins", "x.jar")).toBe("/plugins/x.jar");
    expect(joinGuarded("/", "x.jar")).toBe("/x.jar");
    expect(() => joinGuarded("/../", "x")).toThrow();
  });
});

describe("file and backup list normalization", () => {
  it("normalizes directory listings (folders first)", () => {
    const rows = normalizeFileList(
      [
        { name: "server.properties", path: "server.properties", dir: false, size: 120 },
        { name: "plugins", path: "plugins", dir: true },
      ],
      "/",
    );
    expect(rows.map((r) => [r.name, r.isDir, r.path])).toEqual([["plugins", true, "/plugins"], ["server.properties", false, "/server.properties"]]);
  });
  it("normalizes backups", () => {
    expect(normalizeBackups([{ backup_id: "b1", file: "b1.zip", size: 5 }])).toEqual([{ id: "b1", name: "b1.zip", sizeBytes: 5, createdAt: null }]);
    expect(normalizeBackups(null)).toEqual([]);
  });
});
