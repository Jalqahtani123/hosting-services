import { beforeAll, describe, expect, it } from "vitest";
import { buildContainerSpec, parseTps } from "@/lib/provisioner/docker";
import type { ServerWithNode } from "@/lib/provisioner/types";
import { applyPortLock, lockedPortProperties } from "@/lib/port-lock";
import { isRconNoise, isChatLine, isJoinLine, completePlayer, filterCounts } from "@/lib/console-filter";
import { DEFAULT_PROPERTIES, parseProperties } from "@/lib/properties";

beforeAll(() => {
  process.env.HOST_SERVERS_DIR = "/DATA/AppData/mc-hosting/servers";
  process.env.AUTH_SECRET = "test-secret";
});

function server(overrides: Partial<ServerWithNode> = {}): ServerWithNode {
  return {
    id: "srv1", name: "Test", ownerId: "u1", nodeId: "n1", groupId: null, planId: null, presetId: null, status: "STOPPED", edition: "JAVA", software: "PAPER",
    version: "1.21.11", ramGb: 6, cpuCores: 3, storageGb: 50, databases: 0, backupSlots: 2, numericIp: "1.2.3.4", port: 25600, subdomain: null,
    provisioner: "DOCKER", containerId: null, pterodactylId: null, pterodactylUuid: null, countsTowardPool: true, isExternal: false, jvmPreset: "AIKAR",
    customJvmArgs: null, startupDirty: false, sortOrder: 0, monthlyPrice: 0, autoRenew: true, expiresAt: null, suspendedReason: null, lastStartedAt: null,
    createdAt: new Date(), updatedAt: new Date(), node: null, preset: null,
    ...overrides,
  } as ServerWithNode;
}

describe("Docker spec: network and binding invariants", () => {
  it("every published port binds 0.0.0.0, never a single interface", () => {
    for (const s of [server(), server({ software: "BEDROCK", edition: "BEDROCK", version: "LATEST", bedrockPort: 19160, port: 19160 } as never), server({ bedrockEnabled: true } as never)]) {
      const spec = buildContainerSpec(s);
      for (const list of Object.values(spec.HostConfig.PortBindings)) {
        for (const b of list) expect(b.HostIp).toBe("0.0.0.0");
      }
    }
  });

  it("uses bridge networking with explicit public resolvers and unless-stopped restarts", () => {
    const spec = buildContainerSpec(server());
    expect(spec.HostConfig.NetworkMode).toBe("bridge");
    expect(spec.HostConfig.Dns).toEqual(["1.1.1.1", "8.8.8.8"]);
    expect(spec.HostConfig.RestartPolicy).toEqual({ Name: "unless-stopped" });
  });

  it("a Bedrock server with no MAX_PLAYERS value omits the variable instead of writing 0", () => {
    const spec = buildContainerSpec(server({ software: "BEDROCK", edition: "BEDROCK", version: "LATEST", maxPlayers: 0 } as never));
    expect(spec.Env.some((e) => e.startsWith("MAX_PLAYERS="))).toBe(false);
  });

  it("strips newlines and semicolons from the Bedrock server name so it cannot inject env entries", () => {
    const spec = buildContainerSpec(server({ software: "BEDROCK", edition: "BEDROCK", version: "LATEST", name: "Good\nEVIL=1;rm" } as never));
    const name = spec.Env.find((e) => e.startsWith("SERVER_NAME="))!;
    expect(name).toBe("SERVER_NAME=Good EVIL=1 rm");
    expect(spec.Env.filter((e) => e.includes("EVIL=1"))).toHaveLength(1);
  });

  it("Java env never carries server.properties ownership away from the panel", () => {
    const spec = buildContainerSpec(server());
    expect(spec.Env).toContain("SKIP_SERVER_PROPERTIES=true");
    expect(spec.Env).toContain("ENABLE_RCON=true");
  });
});

describe("port lock on server.properties", () => {
  it("is idempotent: applying it twice gives the same text", () => {
    const text = "#Minecraft server properties\nmotd=Hi\nserver-ip=10.0.0.5\nserver-port=25565\nmax-players=10\n";
    const once = applyPortLock(text, server());
    expect(applyPortLock(once, server())).toBe(once);
  });

  it("returns the input unchanged when the locked keys already match", () => {
    // Docker containers always lock server-port to the image's own port (25565).
    const text = "server-ip=\nserver-port=25565\nmotd=A\n";
    expect(applyPortLock(text, server())).toBe(text);
  });

  it("keeps the customer's other settings and comments", () => {
    const out = applyPortLock("# keep me\nmotd=Hello\nserver-ip=1.2.3.4\n", server());
    expect(out).toContain("# keep me");
    expect(parseProperties(out).motd).toBe("Hello");
    expect(parseProperties(out)["server-ip"]).toBe("");
  });

  it("Docker containers listen on the image port, Crafty/Pterodactyl on the allocated port", () => {
    expect(lockedPortProperties({ software: "PAPER", provisioner: "DOCKER", port: 25603 })["server-port"]).toBe("25565");
    expect(lockedPortProperties({ software: "PAPER", provisioner: "CRAFTY", port: 25603 })["server-port"]).toBe("25603");
    expect(lockedPortProperties({ software: "PAPER", provisioner: "CRAFTY", port: null })["server-port"]).toBe("25565");
  });

  it("a Bedrock file gets the v4 and v6 keys too, and the default properties are clean", () => {
    const keys = lockedPortProperties({ software: "BEDROCK", provisioner: "DOCKER", port: 19160 });
    expect(keys).toEqual({ "server-port": "19132", "server-portv4": "19132", "server-portv6": "19133" });
    expect(DEFAULT_PROPERTIES).toMatch(/^server-ip=$/m);
    expect(DEFAULT_PROPERTIES).toMatch(/^broadcast-rcon-to-ops=false$/m);
  });
});

describe("parseTps edge strings", () => {
  it.each([
    ["TPS from last 1m, 5m, 15m: 20.0, 20.0, 19.5", 20],
    ["TPS: 0", 0],
    ["TPS: 25.0", 20],
    ["§aTPS: §c15.5", 15.5],
    ["\u001b[32mTPS: 19.8\u001b[0m", 19.8],
    ["Average time per tick: 25 ms", 20],
    ["Average time per tick: 100 ms", 10],
  ])("parses %j as %p", (input, expected) => {
    expect(parseTps(input)).toBe(expected);
  });

  it.each([
    "",
    "no numbers here",
    "TPS: abc",
    "TPS: 1.2.3",
    "TPS: .",
    "Average time per tick: 0 ms",
    "Average time per tick: ms",
  ])("returns null for %j", (input) => {
    expect(parseTps(input)).toBeNull();
  });
});

describe("RCON noise filter", () => {
  it.each([
    "[12:00:00 INFO]: Thread RCON Client /127.0.0.1 started",
    "[12:00:01 INFO]: Thread RCON Client /10.0.0.2 shutting down",
    "  [12:00:01 INFO]: Thread RCON Client /10.0.0.2 started   ",
    "[12:00:01] [RCON Client /1.2.3.4 thread/INFO]: Thread RCON Client started",
  ])("hides the panel's RCON polling line: %j", (line) => {
    expect(isRconNoise(line)).toBe(true);
  });

  it.each([
    "[12:00:00 INFO]: Thread RCON Listener started",
    "[12:00:00 INFO]: RCON running on 0.0.0.0:25575",
    "[12:00:00 INFO]: Steve joined the game",
    "[12:00:00 WARN]: Thread RCON Client /1.2.3.4 started with errors",
    "",
  ])("keeps unrelated log line: %j", (line) => {
    expect(isRconNoise(line)).toBe(false);
  });
});

describe("console classifiers and tab completion", () => {
  it("recognises chat, joins and plain text", () => {
    expect(isChatLine("info", "[12:00:00] [Server thread/INFO]: <Steve> hi")).toBe(true);
    expect(isChatLine("info", "[Not Secure] <Alex> hello")).toBe(true);
    expect(isChatLine("info", "Done (3.2s)! For help, type \"help\"")).toBe(false);
    expect(isJoinLine("Steve joined the game")).toBe(true);
    expect(isJoinLine("Alex left the game")).toBe(true);
    expect(isJoinLine("the game is joined by nobody")).toBe(false);
  });

  it("completes the last word case-insensitively and cycles on repeat", () => {
    const names = ["Steve", "Stella", "Alex"];
    expect(completePlayer("tp ste", names)?.value).toBe("tp Stella");
    expect(completePlayer("tp ste", names, 1)?.value).toBe("tp Steve");
    expect(completePlayer("tp ste", names, -1)?.value).toBe("tp Steve");
  });

  it("does not replace a bare command with a player name, and returns null when nothing matches", () => {
    expect(completePlayer("say", ["Steve"])).toBeNull();
    expect(completePlayer("tp zz", ["Steve"])).toBeNull();
    expect(completePlayer("", ["Steve"])).toBeNull();
    expect(completePlayer("tp s", [])).toBeNull();
  });

  it("counts filters from the same groups", () => {
    const groups = [
      { level: "error", head: { level: "error", text: "boom" } },
      { level: "warn", head: { level: "warn", text: "meh" } },
      { level: "info", head: { level: "info", text: "Steve joined the game" } },
    ] as never;
    expect(filterCounts(groups)).toMatchObject({ all: 3, errors: 1, warnings: 1, joins: 1 });
  });
});
