import { describe, expect, it, beforeAll } from "vitest";
import { buildContainerSpec, demuxDockerStream } from "@/lib/provisioner/docker";
import type { ServerWithNode } from "@/lib/provisioner/types";

beforeAll(() => {
  process.env.HOST_SERVERS_DIR = "/DATA/AppData/mc-hosting/servers";
  process.env.AUTH_SECRET = "test-secret";
});

function server(overrides: Partial<ServerWithNode> = {}): ServerWithNode {
  return {
    id: "srv1", name: "Test", ownerId: "u1", nodeId: "n1", groupId: null, planId: null, presetId: null, status: "STOPPED", edition: "JAVA", software: "PAPER",
    version: "1.21.11", ramGb: 6, cpuCores: 3, storageGb: 50, databases: 0, backupSlots: 2, numericIp: "1.2.3.4", port: 25570, subdomain: null,
    provisioner: "DOCKER", containerId: null, pterodactylId: null, pterodactylUuid: null, countsTowardPool: true, isExternal: false, jvmPreset: "AIKAR",
    customJvmArgs: null, startupDirty: false, sortOrder: 0, monthlyPrice: 0, autoRenew: true, expiresAt: null, suspendedReason: null, lastStartedAt: null,
    createdAt: new Date(), updatedAt: new Date(), node: null, preset: null,
    ...overrides,
  } as ServerWithNode;
}

describe("docker container spec (itzg/minecraft-server)", () => {
  it("sets exact RAM, TYPE, VERSION and the allocated host port", () => {
    const spec = buildContainerSpec(server());
    expect(spec.Image).toBe("itzg/minecraft-server:latest");
    expect(spec.Env).toEqual(expect.arrayContaining(["EULA=TRUE", "TYPE=PAPER", "VERSION=1.21.11", "MEMORY=6G", "USE_AIKAR_FLAGS=true", "TZ=Asia/Qatar"]));
    expect(spec.HostConfig.PortBindings["25565/tcp"]).toEqual([{ HostPort: "25570" }]);
    expect(spec.HostConfig.Binds).toEqual(["/DATA/AppData/mc-hosting/servers/srv1:/data"]);
    expect(spec.HostConfig.NanoCpus).toBe(3_000_000_000);
    expect(spec.HostConfig.Memory).toBe(Math.round(6 * 1.25 * 1024 ** 3));
    expect(spec.HostConfig.MemorySwap).toBe(Math.round(6 * 1.25 * 1024 ** 3));
  });

  it("NanoCpus follows vcpuCount (falls back to cpuCores for legacy rows)", () => {
    expect(buildContainerSpec(server({ vcpuCount: 4 } as never)).HostConfig.NanoCpus).toBe(4_000_000_000);
    expect(buildContainerSpec(server({ vcpuCount: null, cpuCores: 2 } as never)).HostConfig.NanoCpus).toBe(2_000_000_000);
  });

  it("maps every Java TYPE and passes ZGC flags", () => {
    for (const sw of ["VANILLA", "FORGE", "FABRIC", "PURPUR", "NEOFORGE"] as const) {
      expect(buildContainerSpec(server({ software: sw })).Env).toContain(`TYPE=${sw}`);
    }
    const zgc = buildContainerSpec(server({ jvmPreset: "ZGC" }));
    expect(zgc.Env.find((e) => e.startsWith("JVM_XX_OPTS="))).toContain("-XX:+ZGenerational");
  });

  it("uses the bedrock image and UDP port for Bedrock", () => {
    const spec = buildContainerSpec(server({ edition: "BEDROCK", software: "BEDROCK", version: "LATEST", port: 19140 }));
    expect(spec.Image).toContain("minecraft-bedrock-server");
    expect(spec.HostConfig.PortBindings["19132/udp"]).toEqual([{ HostPort: "19140" }]);
  });

  it("passes preset plugins as Modrinth projects", () => {
    const spec = buildContainerSpec(
      server({ preset: { items: [{ kind: "PLUGIN", modrinth: "luckperms" }, { kind: "PLUGIN", modrinth: "viaversion" }, { kind: "CONFIG", path: "x" }] } as never }),
    );
    expect(spec.Env).toContain("MODRINTH_PROJECTS=luckperms,viaversion");
  });
});

describe("java runtime & bedrock in the container spec", () => {
  it("picks the itzg Java tag and maps Bedrock UDP to the same host port", () => {
    const spec = buildContainerSpec(server({ javaVersion: 17, bedrockEnabled: true, port: 25580, bedrockPort: 19147 }));
    expect(spec.Image).toBe("itzg/minecraft-server:java17");
    expect(spec.HostConfig.PortBindings["19132/udp"]).toEqual([{ HostPort: "19147" }]);
    expect(spec.ExposedPorts).toHaveProperty("19132/udp");
    expect(buildContainerSpec(server()).HostConfig.PortBindings).not.toHaveProperty("19132/udp");
  });
});

describe("docker log demux", () => {
  it("strips the 8-byte stream headers", () => {
    const frame = (type: number, text: string) => {
      const body = Buffer.from(text);
      const h = Buffer.alloc(8);
      h[0] = type;
      h.writeUInt32BE(body.length, 4);
      return Buffer.concat([h, body]);
    };
    expect(demuxDockerStream(Buffer.concat([frame(1, "hello\n"), frame(2, "err\n")]))).toBe("hello\nerr\n");
  });

  it("returns plain text unchanged when not multiplexed", () => {
    expect(demuxDockerStream(Buffer.from("plain log line\n"))).toBe("plain log line\n");
  });
});
