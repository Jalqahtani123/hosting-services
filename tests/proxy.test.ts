import { beforeAll, describe, expect, it } from "vitest";
import { buildContainerSpec } from "@/lib/provisioner/docker";
import { heapSizing } from "@/lib/jvm";
import type { ServerWithNode } from "@/lib/provisioner/types";
import { isProxy, SOFTWARE_INFO, versionsFor, defaultPort, normalizeVelocityVersion, VELOCITY_VERSIONS } from "@/lib/minecraft";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PROXY_BACKEND_WARNING, PROXY_CONTAINER_PORT, PROXY_NETWORK_NOTE, PROXY_SECRET_NOTE, bungeeBackendSteps, velocityBackendSteps, defaultBungeeYml, defaultVelocityToml, patchBungeeHost, patchVelocityBind, planProxyFiles,
} from "@/lib/proxy-config";
import { DEFAULT_ALLOWED_SOFTWARE, DEFAULT_PLAN_CONFIG, PROXY_SOFTWARE_KEYS, SOFTWARE_KEYS, parsePlanConfig, parseSoftware } from "@/lib/plan-config";
import { GAME_SERVER_KEYS, PROXY_KEYS, SOFTWARE_CARDS, versionsForKey } from "@/lib/plan-software";
import { TOOLS, toolLock, toolsFor } from "@/components/panel/tools";
import { generateForwardingSecret } from "@/lib/proxy-secret";
import { orderVersionProblem } from "@/lib/order-version";
import { trialVersions, TRIAL_SOFTWARE } from "@/lib/trial";

beforeAll(() => {
  process.env.HOST_SERVERS_DIR = "/DATA/AppData/mc-hosting/servers";
  process.env.AUTH_SECRET = "test-secret";
});

function server(overrides: Record<string, unknown> = {}): ServerWithNode {
  return {
    id: "srv1", name: "Net", slug: "net", ownerId: "u1", nodeId: "n1", status: "STOPPED", edition: "JAVA", software: "VELOCITY", version: "latest", ramGb: 2,
    cpuCores: 2, vcpuCount: 2, numericIp: "1.2.3.4", port: 25610, provisioner: "DOCKER", jvmPreset: "NONE", customJvmArgs: null, javaVersion: null,
    node: null, preset: null, ...overrides,
  } as unknown as ServerWithNode;
}

describe("proxy software model", () => {
  it("BungeeCord exists next to Velocity and both are proxies", () => {
    expect(SOFTWARE_INFO.BUNGEECORD.kind).toBe("proxy");
    expect(isProxy("VELOCITY")).toBe(true);
    expect(isProxy("BUNGEECORD")).toBe(true);
    expect(isProxy("PAPER")).toBe(false);
    expect(isProxy(undefined)).toBe(false);
    expect(versionsFor("BUNGEECORD")).toEqual(["latest"]);
    expect(versionsFor("VELOCITY")[0]).toMatch(/^3\./); // existing Velocity servers keep their versions
    expect(defaultPort("BUNGEECORD")).toBe(25577);
  });
});

describe("proxy container spec (itzg/mc-proxy)", () => {
  it("Velocity: TYPE=VELOCITY, no EULA / RCON / server.properties env, data in /server, internal port 25577 on the customer's host port", () => {
    const spec = buildContainerSpec(server());
    expect(spec.Image).toBe("itzg/mc-proxy:java25");
    expect(spec.Env).toEqual(expect.arrayContaining(["TYPE=VELOCITY", "INIT_MEMORY=512M", "MAX_MEMORY=1638M"]));
    expect(spec.Env.some((e) => /^(EULA|ENABLE_RCON|RCON_PASSWORD|SKIP_SERVER_PROPERTIES|VERSION|JVM_XX_OPTS|VELOCITY_VERSION)=/.test(e))).toBe(false);
    expect(spec.HostConfig.Binds).toEqual(["/DATA/AppData/mc-hosting/servers/customer_net:/server"]);
    expect(spec.HostConfig.PortBindings).toEqual({ [`${PROXY_CONTAINER_PORT}/tcp`]: [{ HostIp: "0.0.0.0", HostPort: "25610" }] });
  });

  it("BungeeCord: TYPE=BUNGEECORD and the java tag follows the selected runtime", () => {
    const spec = buildContainerSpec(server({ software: "BUNGEECORD", javaVersion: 17 }));
    expect(spec.Env).toContain("TYPE=BUNGEECORD");
    expect(spec.Image).toBe("itzg/mc-proxy:java17");
  });

  it("BungeeCord: no VELOCITY_VERSION, explicit java21 tag (never :latest), container port 25577", () => {
    const spec = buildContainerSpec(server({ software: "BUNGEECORD", version: "latest", javaVersion: null }));
    expect(spec.Image).toBe("itzg/mc-proxy:java21");
    expect(spec.Env).toContain("TYPE=BUNGEECORD");
    expect(spec.Env.some((e) => e.startsWith("VELOCITY_VERSION="))).toBe(false);
    expect(Object.keys(spec.ExposedPorts)).toEqual([`${PROXY_CONTAINER_PORT}/tcp`]);
    expect(PROXY_CONTAINER_PORT).toBe(25577);
  });

  it.each([
    ["3.4.0", null, "java21", "3.4.0"],
    ["3.5.1", null, "java21", "3.5.1"],
    ["4.4.1", 21, "java25", "4.4.1"],
    ["4.4.1", null, "java25", "4.4.1"],
    ["3.3.0", null, "java21", "3.3.0-SNAPSHOT"],
    ["3.3.0", 17, "java17", "3.3.0-SNAPSHOT"],
    ["3.3.0-SNAPSHOT", 8, "java17", "3.3.0-SNAPSHOT"],
    ["3.4.0", 11 as never, "java17", "3.4.0"],
  ])("Velocity %s with stored java %s -> %s, VELOCITY_VERSION=%s", (version, javaVersion, tag, id) => {
    const spec = buildContainerSpec(server({ version, javaVersion }));
    expect(spec.Image).toBe(`itzg/mc-proxy:${tag}`);
    expect(spec.Env).toContain("TYPE=VELOCITY");
    expect(spec.Env).toContain(`VELOCITY_VERSION=${id}`);
  });

  it.each(["latest", "", "x;rm -rf", "3.4.0\nTYPE=CUSTOM", "$(id)"])("Velocity version %j injects nothing and runs java25", (version) => {
    const spec = buildContainerSpec(server({ version, javaVersion: 17 }));
    expect(spec.Env.some((e) => e.startsWith("VELOCITY_VERSION="))).toBe(false);
    expect(spec.Env.filter((e) => e.startsWith("TYPE="))).toEqual(["TYPE=VELOCITY"]);
    expect(spec.Image).toBe("itzg/mc-proxy:java25");
  });

  it("honours the DOCKER_PROXY_IMAGE base but still pins the java tag", () => {
    process.env.DOCKER_PROXY_IMAGE = "registry.local/mc-proxy:latest";
    try {
      expect(buildContainerSpec(server({ version: "3.4.0" })).Image).toBe("registry.local/mc-proxy:java21");
    } finally {
      delete process.env.DOCKER_PROXY_IMAGE;
    }
  });

  it("normalizeVelocityVersion: valid Fill ids pass, legacy 3.3.0 maps to the snapshot, everything else is null", () => {
    expect(normalizeVelocityVersion(" 3.5.1 ")).toBe("3.5.1");
    expect(normalizeVelocityVersion("4.4.1")).toBe("4.4.1");
    expect(normalizeVelocityVersion("3.4.0-SNAPSHOT")).toBe("3.4.0-SNAPSHOT");
    expect(normalizeVelocityVersion("4.0-pre2")).toBe("4.0-pre2");
    expect(normalizeVelocityVersion("3.3.0")).toBe("3.3.0-SNAPSHOT");
    for (const bad of ["latest", "", "  ", "x;rm -rf", "3.4.0;id", "v3.4.0", "3", "3.4.0.1", null, undefined]) {
      expect(normalizeVelocityVersion(bad as string | null)).toBeNull();
    }
  });

  it("every static Velocity id is a published Fill id and matches the helper's regex", () => {
    const fixture = JSON.parse(readFileSync(join(__dirname, "fixtures/version-catalog/fill-projects.json"), "utf8"));
    const fillIds = new Set<string>((fixture as { projects: { project: { id: string }; versions: Record<string, string[]> }[] }).projects.filter((p) => p.project.id === "velocity").flatMap((p) => Object.values(p.versions).flat()));
    for (const id of VELOCITY_VERSIONS) {
      expect(id).toMatch(/^\d+\.\d+(\.\d+)?(-SNAPSHOT|-pre\d+)?$/);
      expect(fillIds.has(id), id).toBe(true);
    }
  });

  it("the proxy console hides the game quick commands and disables the input", () => {
    const src = readFileSync(join(__dirname, "../src/components/panel/console-pro.tsx"), "utf8");
    expect(src).toContain("isProxy ? (");
    expect(src).toContain('t("panel.con.proxyNote")');
    expect(readFileSync(join(__dirname, "../src/lib/i18n-app-panel.ts"), "utf8")).toContain("Proxies do not accept remote console commands: use the Proxy tool and restart.");
    expect(src.indexOf("QUICK_COMMANDS.map")).toBeGreaterThan(src.indexOf("isProxy ? ("));
    expect(src).toMatch(/disabled=\{isProxy\}/);
    expect(readFileSync(join(__dirname, "../src/components/panel/server-panel.tsx"), "utf8")).toContain("isProxy={isProxy(server.software)}");
  });

  it("game servers are untouched: /data mount, EULA, RCON, TYPE, VERSION", () => {
    const spec = buildContainerSpec(server({ software: "PAPER", version: "1.21.11", ramGb: 6 }));
    expect(spec.HostConfig.Binds).toEqual(["/DATA/AppData/mc-hosting/servers/customer_net:/data"]);
    const heap = heapSizing(6, "server");
    expect(spec.Env).toEqual(expect.arrayContaining(["EULA=TRUE", "TYPE=PAPER", "VERSION=1.21.11", `INIT_MEMORY=${heap.init}`, `MAX_MEMORY=${heap.max}`, "ENABLE_RCON=true", "SKIP_SERVER_PROPERTIES=true"]));
    expect(spec.Env.some((e) => /^MEMORY=/.test(e))).toBe(false);
    expect(Object.keys(spec.ExposedPorts)).toEqual(["25565/tcp"]);
  });
});

describe("proxy config generation", () => {
  it("Velocity default binds 0.0.0.0 on the container port, uses modern forwarding with a secret file and has no game-server keys", () => {
    const t = defaultVelocityToml({ maxPlayers: 40 });
    expect(t).toContain(`bind = "0.0.0.0:${PROXY_CONTAINER_PORT}"`);
    expect(t).toContain('player-info-forwarding-mode = "modern"');
    expect(t).toContain('forwarding-secret-file = "forwarding.secret"');
    expect(t).toContain("show-max-players = 40");
    expect(t).toContain("[servers]");
    expect(t).not.toMatch(/server-port|level-name|eula/);
  });

  it("BungeeCord default binds host 0.0.0.0 on the container port with ip_forward", () => {
    const y = defaultBungeeYml();
    expect(y).toContain(`host: 0.0.0.0:${PROXY_CONTAINER_PORT}`);
    expect(y).toContain("ip_forward: true");
    expect(y).toContain("online_mode: true");
  });

  it("forwarding secrets are random, url-safe and long enough", () => {
    const a = generateForwardingSecret();
    expect(a).toMatch(/^[\w-]{24}$/);
    expect(a).not.toBe(generateForwardingSecret());
  });

  it("first provision writes config + secret; the default template never embeds the secret", () => {
    const files = planProxyFiles("VELOCITY", { "velocity.toml": null, "forwarding.secret": null }, { secret: "s3cr3tvalue" });
    expect(files.map((f) => f.path).sort()).toEqual(["forwarding.secret", "velocity.toml"]);
    expect(files.find((f) => f.path === "velocity.toml")!.content).not.toContain("s3cr3tvalue");
    expect(files.find((f) => f.path === "forwarding.secret")!.content.trim()).toBe("s3cr3tvalue");
    expect(planProxyFiles("BUNGEECORD", { "config.yml": null }, { secret: "x" }).map((f) => f.path)).toEqual(["config.yml"]);
  });

  it("re-provisioning keeps the customer's edits and the existing secret, only the bind line is re-pinned", () => {
    const custom = 'motd = "Mine"\nbind = "0.0.0.0:9999"\n\n[servers]\nlobby = "10.0.0.5:25601"\ntry = ["lobby"]\n';
    const files = planProxyFiles("VELOCITY", { "velocity.toml": custom, "forwarding.secret": "keepme\n" }, { secret: "new" });
    expect(files).toHaveLength(1);
    expect(files[0].content).toContain(`bind = "0.0.0.0:${PROXY_CONTAINER_PORT}"`);
    expect(files[0].content).toContain('motd = "Mine"');
    expect(files[0].content).toContain('lobby = "10.0.0.5:25601"');
    // nothing to do when the file is already right
    expect(planProxyFiles("VELOCITY", { "velocity.toml": defaultVelocityToml(), "forwarding.secret": "x" }, { secret: "new" })).toEqual([]);
  });

  it("patchVelocityBind only touches the top-level bind, adds it when missing and ignores [table] keys", () => {
    expect(patchVelocityBind('bind = "1.2.3.4:1"\n[advanced]\nbind = "keep"\n')).toBe(`bind = "0.0.0.0:${PROXY_CONTAINER_PORT}"\n[advanced]\nbind = "keep"\n`);
    expect(patchVelocityBind('motd = "x"\n[servers]\n')).toBe(`bind = "0.0.0.0:${PROXY_CONTAINER_PORT}"\nmotd = "x"\n[servers]\n`);
  });

  it("patchBungeeHost rewrites the listener host and nothing else", () => {
    const src = "listeners:\n- host: 127.0.0.1:25565\n  motd: hi\nservers:\n  lobby:\n    address: 10.0.0.5:25601\n";
    expect(patchBungeeHost(src)).toBe(`listeners:\n- host: 0.0.0.0:${PROXY_CONTAINER_PORT}\n  motd: hi\nservers:\n  lobby:\n    address: 10.0.0.5:25601\n`);
    expect(patchBungeeHost("player_limit: -1\n")).toBe("player_limit: -1\n");
  });

  it("the backend warning mentions firewalling, online-mode and UUID spoofing", () => {
    expect(PROXY_BACKEND_WARNING).toMatch(/Firewall/);
    expect(PROXY_BACKEND_WARNING).toMatch(/online-mode/);
    expect(PROXY_BACKEND_WARNING).toMatch(/spoof/);
  });
});

describe("plan gating", () => {
  it("proxies exist as software keys but are never in a default or fallback allow-list", () => {
    expect(SOFTWARE_KEYS).toEqual(expect.arrayContaining(["VELOCITY", "BUNGEECORD"]));
    expect(DEFAULT_ALLOWED_SOFTWARE.some((k) => PROXY_SOFTWARE_KEYS.includes(k))).toBe(false);
    expect(DEFAULT_PLAN_CONFIG.allowedSoftware).toEqual(DEFAULT_ALLOWED_SOFTWARE);
    expect(parseSoftware(null)).toEqual(DEFAULT_ALLOWED_SOFTWARE);
    expect(parseSoftware([])).toEqual(DEFAULT_ALLOWED_SOFTWARE);
    expect(parsePlanConfig(null).allowedSoftware.includes("VELOCITY")).toBe(false);
    expect(parsePlanConfig({}).allowedSoftware.includes("BUNGEECORD")).toBe(false);
  });

  it("an existing stored config is not changed, and an admin can enable a proxy explicitly", () => {
    const stored = ["PAPER", "PURPUR", "VANILLA", "FABRIC", "FORGE", "BEDROCK_GEYSER", "BEDROCK"];
    expect(parseSoftware(stored)).toEqual(stored);
    expect(parseSoftware(["PAPER", "VELOCITY"])).toEqual(["PAPER", "VELOCITY"]);
    expect(parsePlanConfig({ allowedSoftwareJson: ["PAPER", "BUNGEECORD"] }).allowedSoftware).toEqual(["PAPER", "BUNGEECORD"]);
  });

  it("the create flow groups game servers and proxies separately and trials never offer proxies", () => {
    expect(PROXY_KEYS).toEqual(["VELOCITY", "BUNGEECORD"]);
    expect(GAME_SERVER_KEYS.some((k) => PROXY_KEYS.includes(k))).toBe(false);
    expect([...GAME_SERVER_KEYS, ...PROXY_KEYS].sort()).toEqual([...SOFTWARE_KEYS].sort());
    expect(SOFTWARE_CARDS.VELOCITY.software).toBe("VELOCITY");
    expect(SOFTWARE_CARDS.BUNGEECORD.software).toBe("BUNGEECORD");
    expect((TRIAL_SOFTWARE as readonly string[]).some((k) => k === "VELOCITY" || k === "BUNGEECORD")).toBe(false);
    expect(trialVersions("PAPER").length).toBeGreaterThan(0);
  });
});

describe("panel tools for proxies", () => {
  const perms = { owner: true, staff: false, power: true, console: true, consoleView: true, files: true, properties: true, schedules: true, backups: true, settings: true, billing: true, subusers: true } as never;
  const ctrl = (software: string) => ({ software, edition: "JAVA", provisioner: "DOCKER", status: "RUNNING", billingState: "ACTIVE" }) as never;

  it("hides world / properties / MOTD / players / profiler tools on proxies and shows the proxy setup tool", () => {
    const ids = toolsFor("VELOCITY").map((t) => t.id);
    for (const hidden of ["world", "properties", "motd", "players", "icon", "resourcepack", "profiler", "mctools", "presets"]) expect(ids).not.toContain(hidden);
    expect(ids).toEqual(expect.arrayContaining(["console", "files", "proxy", "versions", "backups", "java", "plugins"]));
    expect(toolLock("properties", ctrl("BUNGEECORD"), perms)).toMatch(/proxy/i);
    expect(toolLock("proxy", ctrl("BUNGEECORD"), perms)).toBeNull();
  });

  it("game servers never see the proxy tool and keep every other tool", () => {
    const ids = toolsFor("PAPER").map((t) => t.id);
    expect(ids).not.toContain("proxy");
    expect(ids.length).toBe(TOOLS.length - 1);
    expect(toolLock("proxy", ctrl("PAPER"), perms)).toMatch(/proxy/i);
    expect(toolLock("world", ctrl("PAPER"), perms)).toBeNull();
  });
});

describe("create-action version validation", () => {
  const live = new Set(["PAPER:1.20.2", "VANILLA:1.20.2", "VANILLA:24w14a"]);
  const isAllowed = async (sw: string, v: string) => live.has(`${sw}:${v}`) || v === "latest";

  it("keeps the curated versions valid and accepts anything the catalog lists", async () => {
    expect(await orderVersionProblem("PAPER", "1.21.11", isAllowed)).toBeNull();
    expect(await orderVersionProblem("PAPER", "1.20.2", isAllowed)).toBeNull();
    expect(await orderVersionProblem("VANILLA", "24w14a", isAllowed)).toBeNull();
  });

  it("rejects versions that do not exist, malformed input and Geyser on 1.8", async () => {
    expect(await orderVersionProblem("PAPER", "9.99.9", isAllowed)).toBe("Unsupported version for this software");
    expect(await orderVersionProblem("PAPER", "1.21; rm -rf /", isAllowed)).toBe("Unsupported version for this software");
    expect(await orderVersionProblem("BEDROCK_GEYSER", "1.8.8", isAllowed)).toBe("Unsupported version for this software");
    expect(await orderVersionProblem("PAPER", "1.8.8", isAllowed)).toBeNull();
  });

  it("blocks a preset Java runtime that cannot start the version or the proxy before anything is created", async () => {
    expect(await orderVersionProblem("PAPER", "1.21.11", isAllowed, 17)).toMatch(/needs at least Java 21/);
    expect(await orderVersionProblem("PAPER", "1.21.11", isAllowed, 21)).toBeNull();
    expect(await orderVersionProblem("VELOCITY", "latest", isAllowed, 8)).toMatch(/at least Java 25/);
    expect(await orderVersionProblem("VELOCITY", "3.4.0", isAllowed, 8)).toMatch(/at least Java 17/);
    expect(await orderVersionProblem("BUNGEECORD", "latest", isAllowed, 8)).toBeNull();
  });

  it("proxies order with 'latest'", () => {
    expect(versionsForKey("BUNGEECORD")).toEqual(["latest"]);
  });
});

describe("client bundle safety and proxy header", () => {
  const read = (f: string) => require("node:fs").readFileSync(require("node:path").join(__dirname, "..", f), "utf8") as string;
  it("modules imported by client components carry no node:* or server-only imports", () => {
    for (const f of ["src/lib/proxy-config.ts", "src/lib/java.ts", "src/lib/version-catalog-core.ts", "src/lib/minecraft.ts", "src/lib/upload-rules.ts"]) {
      expect(read(f), f).not.toMatch(/from "node:|from "server-only"|import "server-only"/);
    }
    expect(read("src/lib/proxy-secret.ts")).toContain('import "server-only"');
  });
  it("the TPS tile is hidden for proxies and the grid shrinks to five columns", () => {
    const summary = read("src/components/panel/header-summary.tsx");
    expect(summary).toContain("{showTps && (");
    expect(summary).toContain("lg:grid-cols-5");
    expect(read("src/components/panel/header.tsx")).toContain("showTps={!isProxy(server.software)}");
  });
});

describe("proxy setup instructions are truthful", () => {
  it("templates never point a backend at 25565 or loopback", () => {
    const yml = defaultBungeeYml({});
    const toml = defaultVelocityToml({});
    expect(yml).toContain("address: 203.0.113.10:25601");
    expect(yml).not.toMatch(/address: 127\.0\.0\.1/);
    expect(yml).not.toContain(":25565");
    expect(toml).not.toContain(":25565");
    expect(toml).toContain("25601");
    expect(patchBungeeHost(yml)).toContain(`host: 0.0.0.0:${PROXY_CONTAINER_PORT}`);
  });

  it("instructions cover the customer port, restarts and the exact forwarding keys", () => {
    const v = velocityBackendSteps().join("\n");
    const b = bungeeBackendSteps().join("\n");
    for (const t of [v, b, PROXY_NETWORK_NOTE]) expect(t).not.toContain("25565" + "\"");
    expect(v).toMatch(/25600-25699/);
    expect(v).toMatch(/restart this proxy/i);
    expect(v).toMatch(/Restart the backend/);
    expect(v).toContain("config/paper-global.yml");
    expect(v).toContain("proxies.velocity.enabled");
    expect(v).toContain("online-mode=false");
    expect(v).toContain("FabricProxy-Lite");
    expect(v).toMatch(/Vanilla servers cannot use Velocity modern forwarding, and Forge has no built-in support/);
    expect(b).toMatch(/25600-25699/);
    expect(b).toContain("ip_forward: true");
    expect(b).toContain("bungeecord: true");
    expect(b).toContain("spigot.yml");
    expect(b).toMatch(/Vanilla servers cannot use BungeeCord forwarding, and Forge has no built-in support/);
    expect(PROXY_NETWORK_NOTE).toMatch(/ask staff\/support/);
    expect(PROXY_SECRET_NOTE).toContain("Do not delete forwarding.secret");
  });
});
