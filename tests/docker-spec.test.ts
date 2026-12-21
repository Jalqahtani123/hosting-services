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
    expect(spec.Env).toEqual(expect.arrayContaining(["EULA=TRUE", "TYPE=PAPER", "VERSION=1.21.11", "INIT_MEMORY=1G", "MAX_MEMORY=4915M", "TZ=Asia/Qatar"]));
    expect(spec.HostConfig.PortBindings["25565/tcp"]).toEqual([{ HostIp: "0.0.0.0", HostPort: "25570" }]);
    expect(spec.HostConfig.NetworkMode).toBe("bridge");
    expect(spec.HostConfig.Dns).toEqual(["1.1.1.1", "8.8.8.8"]);
    expect(spec.HostConfig.Binds).toEqual(["/DATA/AppData/mc-hosting/servers/srv1:/data"]);
    expect(spec.HostConfig.NanoCpus).toBe(3_000_000_000);
    expect(spec.HostConfig.Memory).toBe(6 * 1024 ** 3);
    expect(spec.HostConfig.MemorySwap).toBe(6 * 1024 ** 3);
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
    expect(spec.HostConfig.PortBindings["19132/udp"]).toEqual([{ HostIp: "0.0.0.0", HostPort: "19140" }]);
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
    expect(spec.HostConfig.PortBindings["19132/udp"]).toEqual([{ HostIp: "0.0.0.0", HostPort: "19147" }]);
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

describe("customer folders and container names", () => {
  it("binds the permanent customer_<slug> folder for new servers and the id folder for legacy ones", () => {
    expect(buildContainerSpec(server({ slug: "my_world" } as never)).HostConfig.Binds).toEqual(["/DATA/AppData/mc-hosting/servers/customer_my_world:/data"]);
    expect(buildContainerSpec(server()).HostConfig.Binds).toEqual(["/DATA/AppData/mc-hosting/servers/srv1:/data"]);
  });
  it("labels the slug (never the folder path)", () => {
    const labels = buildContainerSpec(server({ slug: "my_world" } as never)).Labels;
    expect(labels["mc-hosting.slug"]).toBe("my_world");
    expect(JSON.stringify(labels)).not.toContain("/DATA");
  });
});

describe("Java container spec", () => {
  it("uses the itzg Java image, TCP 25565 inside, the allocated 25600-25699 port outside, RCON and exact limits", () => {
    const spec = buildContainerSpec(server({ slug: "abc", port: 25601, ramGb: 4, vcpuCount: 2 } as never));
    expect(spec.Image).toBe("itzg/minecraft-server:latest");
    expect(spec.HostConfig.PortBindings["25565/tcp"]).toEqual([{ HostIp: "0.0.0.0", HostPort: "25601" }]);
    expect(spec.Env).toEqual(expect.arrayContaining(["EULA=TRUE", "ENABLE_RCON=true", "INIT_MEMORY=1G", "MAX_MEMORY=3276M"]));
    expect(spec.HostConfig.NanoCpus).toBe(2_000_000_000);
    expect(spec.HostConfig.Memory).toBe(4 * 1024 ** 3);
  });
});

describe("Bedrock container spec (native itzg/minecraft-bedrock-server)", () => {
  const bedrock = (o: Record<string, unknown> = {}) =>
    buildContainerSpec(server({ slug: "bed_fun", name: "Bed Fun", edition: "BEDROCK", software: "BEDROCK", version: "LATEST", port: 25610, bedrockPort: 19170, ramGb: 2, maxPlayers: 12, vcpuCount: 1, ...o } as never));
  it("uses the bedrock image, publishes only UDP 19132 on the 19160-19259 allocation, mounts /data", () => {
    const spec = bedrock();
    expect(spec.Image).toBe("itzg/minecraft-bedrock-server:latest");
    expect(spec.HostConfig.PortBindings).toEqual({ "19132/udp": [{ HostIp: "0.0.0.0", HostPort: "19170" }] });
    expect(Object.keys(spec.ExposedPorts)).toEqual(["19132/udp"]);
    expect(spec.HostConfig.Binds).toEqual(["/DATA/AppData/mc-hosting/servers/customer_bed_fun:/data"]);
  });
  it("sets EULA, SERVER_NAME, VERSION, MAX_PLAYERS and no Java-only variables", () => {
    const env = bedrock().Env;
    expect(env).toEqual(expect.arrayContaining(["EULA=TRUE", "SERVER_NAME=Bed Fun", "VERSION=LATEST", "MAX_PLAYERS=12"]));
    expect(env.some((e) => /^(TYPE|MEMORY|INIT_MEMORY|MAX_MEMORY|ENABLE_RCON|JVM_XX_OPTS|JVM_OPTS|USE_AIKAR_FLAGS)=/.test(e))).toBe(false);
  });
  it("applies the same memory and CPU limits", () => {
    const spec = bedrock();
    expect(spec.HostConfig.Memory).toBe(2 * 1024 ** 3);
    expect(spec.HostConfig.NanoCpus).toBe(1_000_000_000);
  });
  it("omits MAX_PLAYERS for legacy rows and strips separators from the server name", () => {
    expect(bedrock({ maxPlayers: null }).Env.some((e) => e.startsWith("MAX_PLAYERS="))).toBe(false);
    expect(bedrock({ name: "A;B\nC" }).Env).toContain("SERVER_NAME=A B C");
  });
});

describe("Geyser crossplay on a Java server", () => {
  it("publishes the paired UDP port next to the Java TCP port", () => {
    const spec = buildContainerSpec(server({ port: 25601, bedrockPort: 19161, bedrockEnabled: true } as never));
    expect(spec.HostConfig.PortBindings["25565/tcp"]).toEqual([{ HostIp: "0.0.0.0", HostPort: "25601" }]);
    expect(spec.HostConfig.PortBindings["19132/udp"]).toEqual([{ HostIp: "0.0.0.0", HostPort: "19161" }]);
  });
});

describe("container memory and JVM flags", () => {
  const env = (o: Record<string, unknown>) => buildContainerSpec(server(o as never)).Env;
  const get = (e: string[], k: string) => e.find((x) => x.startsWith(`${k}=`))?.slice(k.length + 1);

  it("8 GB game server: starts at 1G, caps the heap at 80% (6553M) and the container at exactly 8 GiB", () => {
    const spec = buildContainerSpec(server({ ramGb: 8 }));
    expect(get(spec.Env, "INIT_MEMORY")).toBe("1G");
    expect(get(spec.Env, "MAX_MEMORY")).toBe("6553M");
    expect(spec.Env.some((e) => e.startsWith("MEMORY="))).toBe(false);
    expect(spec.HostConfig.Memory).toBe(8 * 1024 ** 3);
    expect(spec.HostConfig.MemorySwap).toBe(spec.HostConfig.Memory);
    // the heap leaves at least 15% of the limit for metaspace, buffers and thread stacks
    expect(6553 / (8 * 1024)).toBeLessThanOrEqual(0.85);
  });

  it("never lets the JVM heap reach the container limit, for every plan size", () => {
    for (const ramGb of [1, 2, 3, 4, 6, 8, 12, 16, 32]) {
      const e = env({ ramGb });
      const max = parseInt(get(e, "MAX_MEMORY")!, 10) * (get(e, "MAX_MEMORY")!.endsWith("G") ? 1024 : 1);
      const init = parseInt(get(e, "INIT_MEMORY")!, 10) * (get(e, "INIT_MEMORY")!.endsWith("G") ? 1024 : 1);
      expect(max).toBeLessThanOrEqual(Math.floor(ramGb * 1024 * 0.85));
      expect(init).toBeLessThanOrEqual(max);
    }
  });

  it("a 1 GB plan starts at its 819M cap instead of an initial heap above the maximum", () => {
    const e = env({ ramGb: 1 });
    expect(get(e, "INIT_MEMORY")).toBe("819M");
    expect(get(e, "MAX_MEMORY")).toBe("819M");
  });

  it("omits AlwaysPreTouch for every preset and custom flags, and no longer uses USE_AIKAR_FLAGS", () => {
    for (const jvmPreset of ["AIKAR", "ZGC", "NONE"]) {
      const e = env({ jvmPreset, customJvmArgs: "-XX:+AlwaysPreTouch -Xmx99G -Xms99G" });
      expect(e.join(" ")).not.toMatch(/AlwaysPreTouch|-Xmx|-Xms|USE_AIKAR_FLAGS/);
    }
  });

  it("passes Aikar's G1 flags (without pre-touch) through JVM_XX_OPTS and the -D markers through JVM_OPTS", () => {
    const e = env({ jvmPreset: "AIKAR", vcpuCount: 3 });
    expect(get(e, "JVM_XX_OPTS")).toContain("-XX:+UseG1GC");
    expect(get(e, "JVM_XX_OPTS")).toContain("-XX:MaxGCPauseMillis=200");
    expect(get(e, "JVM_XX_OPTS")).toContain("-XX:ActiveProcessorCount=3");
    expect(get(e, "JVM_OPTS")).toBe("-Dusing.aikars.flags=https://mcflags.emc.gs -Daikars.new.flags=true");
  });

  it("uses Aikar's large-heap variant from a 12 GB heap (a 16 GB plan) and not below", () => {
    expect(get(env({ ramGb: 16, jvmPreset: "AIKAR" }), "JVM_XX_OPTS")).toContain("-XX:G1HeapRegionSize=16M");
    expect(get(env({ ramGb: 8, jvmPreset: "AIKAR" }), "JVM_XX_OPTS")).toContain("-XX:G1HeapRegionSize=8M");
  });

  it("proxies start at 512M and cap at 80% of the plan, inside an exact-size container", () => {
    for (const software of ["VELOCITY", "BUNGEECORD"] as const) {
      const spec = buildContainerSpec(server({ software, ramGb: 2 } as never));
      expect(get(spec.Env, "INIT_MEMORY")).toBe("512M");
      expect(get(spec.Env, "MAX_MEMORY")).toBe("1638M");
      expect(spec.Env.some((e) => e.startsWith("MEMORY="))).toBe(false);
      expect(spec.HostConfig.Memory).toBe(2 * 1024 ** 3);
    }
  });
});
