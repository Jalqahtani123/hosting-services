import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { DICT } from "@/lib/i18n-dict";

const h = vi.hoisted(() => ({
  server: { id: "s1", software: "VELOCITY", version: "3.4.0" } as { id: string; software: string; version: string },
  update: vi.fn(async () => ({})),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/session", () => ({ requireUser: async () => ({ id: "u1", role: "USER" }) }));
vi.mock("@/lib/access", () => ({ assertServerPerm: async () => ({ server: h.server, perms: { owner: true } }), DESTRUCTIVE_STAFF_MESSAGE: "x", powerPermission: () => "power" }));
vi.mock("@/lib/prisma", () => ({ prisma: { server: { update: h.update } } }));

import { setJavaVersion } from "@/actions/tools";
import { buildContainerSpec, stripImageTag } from "@/lib/provisioner/docker";
import { autoJavaVersion, checkJava, minecraftJava } from "@/lib/java";
import { orderVersionProblem } from "@/lib/order-version";
import { describeVersionChange } from "@/lib/version-catalog-core";
import { VersionPicker } from "@/components/version-picker";
import type { ServerWithNode } from "@/lib/provisioner/types";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

beforeAll(() => {
  process.env.HOST_SERVERS_DIR = "/DATA/AppData/mc-hosting/servers";
  process.env.AUTH_SECRET = "test-secret";
});
beforeEach(() => {
  h.update.mockClear();
  h.server = { id: "s1", software: "VELOCITY", version: "3.4.0" };
});

function server(o: Record<string, unknown> = {}): ServerWithNode {
  return {
    id: "srv1", name: "N", slug: "n", ownerId: "u1", nodeId: "n1", status: "STOPPED", edition: "JAVA", software: "VELOCITY", version: "3.4.0", ramGb: 2,
    cpuCores: 2, vcpuCount: 2, numericIp: "1.2.3.4", port: 25610, provisioner: "DOCKER", jvmPreset: "NONE", customJvmArgs: null, javaVersion: null,
    node: null, preset: null, ...o,
  } as unknown as ServerWithNode;
}

describe("wizard Velocity version picker", () => {
  const src = read("src/components/order/order-wizard.tsx");
  it("shows the picker for Velocity and only the note for BungeeCord", () => {
    expect(src).toMatch(/proxySelected && SOFTWARE_CARDS\[softwareKey\]\.software === "BUNGEECORD" \?/);
    expect(src).toContain('tr("cfg.proxyVelocityVersion")');
    // the picker branch is the else branch of the BungeeCord check
    const bungeeAt = src.indexOf('=== "BUNGEECORD" ?');
    expect(src.indexOf("<VersionPicker", bungeeAt)).toBeGreaterThan(bungeeAt);
  });

  it("a Velocity 4.4.1 order with automatic Java is valid and stores Java 25; a mismatched preset Java is refused", async () => {
    const allowed = async () => true;
    expect(await orderVersionProblem("VELOCITY", "4.4.1", allowed, null)).toBeNull();
    expect(autoJavaVersion("4.4.1", "VELOCITY")).toBe(25);
    expect(autoJavaVersion("3.5.1", "VELOCITY")).toBe(21);
    expect(await orderVersionProblem("VELOCITY", "4.4.1", allowed, 21)).toMatch(/at least Java 25/);
    expect(await orderVersionProblem("VELOCITY", "4.4.1", allowed, 25)).toBeNull();
  });
});

describe("Java 25 support", () => {
  it("Java 25 is selectable and ok for game servers and for proxies at or above their minimum", () => {
    expect(checkJava(25, "1.21.11", "PAPER").level).toBe("ok");
    expect(checkJava(25, "26.1", "PAPER").level).toBe("ok");
    expect(checkJava(25, "3.4.0", "VELOCITY").level).toBe("ok");
    expect(checkJava(25, "4.4.1", "VELOCITY").level).toBe("ok");
    expect(checkJava(25, "latest", "BUNGEECORD").level).toBe("ok");
    expect(minecraftJava("26.1")).toBe(25);
    expect(read("src/lib/java.ts")).toMatch(/JAVA_VERSIONS = \[25, 21, 17, 8\]/);
  });

  it("game servers on Java 25 use itzg/minecraft-server:java25", () => {
    expect(buildContainerSpec(server({ software: "PAPER", version: "26.1", javaVersion: 25 })).Image).toBe("itzg/minecraft-server:java25");
  });

  it("Java 8 is rejected for every Velocity version, by checkJava and by setJavaVersion", async () => {
    for (const v of ["3.3.0-SNAPSHOT", "3.4.0", "3.5.1", "4.4.1", "latest"]) expect(checkJava(8, v, "VELOCITY").level, v).toBe("block");
    h.server = { id: "s1", software: "VELOCITY", version: "3.4.0" };
    expect(await setJavaVersion("s1", 8)).toMatchObject({ ok: false });
    expect(h.update).not.toHaveBeenCalled();
  });

  it("the Java tool tells a proxy owner when the stored Java is raised, and highlights Automatic when equal to the auto value", () => {
    const src = read("src/components/panel/java-runtime.tsx");
    expect(src).toContain("proxy-java-raised");
    expect(src).toContain("panel.tools.java.raised");
    expect(DICT["panel.tools.java.raised"].en).toContain("it is raised automatically");
    expect(src).toMatch(/isAuto = server\.javaVersion === null \|\| \(proxy && server\.javaVersion === auto\)/);
  });
});

describe("version switcher", () => {
  it("a stored version the catalog does not list stays the selected option, labelled current", () => {
    const html = renderToStaticMarkup(createElement(VersionPicker, { software: "VELOCITY", value: "3.3.0", onChange: () => undefined, currentVersion: "3.3.0", canRefresh: false }));
    expect(html).toContain('<option value="3.3.0"');
    expect(html).toContain("(current)");
    expect(html.indexOf('value="3.3.0"')).toBeLessThan(html.indexOf('value="3.5.1"'));
  });

  it("(current) appears only for the software the server runs, never for a newly selected software", () => {
    const render = (software: "VELOCITY" | "PURPUR" | "PAPER", value: string, currentVersion?: string) =>
      renderToStaticMarkup(createElement(VersionPicker, { software, value, onChange: () => undefined, currentVersion, canRefresh: false }));
    // BungeeCord server viewing Velocity: the panel passes undefined, so no 'latest' option leaks in
    const velocity = render("VELOCITY", "3.5.1", undefined);
    expect(velocity).not.toContain("latest");
    expect(velocity).not.toContain("(current)");
    // Paper 1.21.4 viewing Purpur: no (current) either
    expect(render("PURPUR", "1.21.4", undefined)).not.toContain("(current)");
    // same software, unlisted stored id: (current)
    expect(render("VELOCITY", "3.3.0", "3.3.0")).toContain("(current)");
    // without currentVersion the early return and prepend never apply
    const src = read("src/components/version-picker.tsx");
    expect(src).toContain("if (currentVersion && value === currentVersion) return;");
    expect(src).toContain("if (currentVersion && !withValue.some");
    const panel = read("src/components/panel/versions.tsx");
    expect(panel.match(/currentVersion=\{software === server\.software \? server\.version : undefined\}/g)).toHaveLength(2);
  });

  it("proxy servers get a proxy intro, game servers keep the world wording", () => {
    const panel = read("src/components/panel/versions.tsx");
    expect(DICT["panel.tools.ver.subProxy"].en).toContain("Switching the proxy version restarts it with the matching Java");
    expect(DICT["panel.tools.ver.sub"].en).toContain("because worlds can't be moved back to an older version.");
    expect(panel).toMatch(/\{proxy \? t\("panel\.tools\.ver\.subProxy"\) : t\("panel\.tools\.ver\.sub"\)\}/);
  });

  it("the panel passes the stored version to the picker", () => {
    expect(read("src/components/panel/versions.tsx")).toContain("currentVersion={software === server.software ? server.version : undefined}");
    expect(read("src/components/version-picker.tsx")).toContain("if (currentVersion && value === currentVersion) return;");
  });

  it("proxy version changes get a proxy message; game-server wording is unchanged", () => {
    const m = describeVersionChange("3.4.0", "4.4.1", "VELOCITY").message!;
    expect(m).toContain("Velocity 4.4.1");
    expect(m).toContain("Java 25");
    expect(m).toContain("config files are kept");
    expect(m).not.toMatch(/worlds|Worlds/);
    expect(describeVersionChange("1.20.4", "1.21.4", "PAPER").message).toMatch(/Worlds are upgraded in place/);
    expect(describeVersionChange("1.20.4", "1.21.4").message).toMatch(/Worlds are upgraded in place/);
  });
});

describe("image reference parsing", () => {
  it("strips only a trailing tag, keeping a registry port", () => {
    expect(stripImageTag("localhost:5000/mc-proxy:latest")).toBe("localhost:5000/mc-proxy");
    expect(stripImageTag("localhost:5000/mc-proxy")).toBe("localhost:5000/mc-proxy");
    expect(stripImageTag("itzg/mc-proxy:latest")).toBe("itzg/mc-proxy");
    expect(stripImageTag("itzg/mc-proxy")).toBe("itzg/mc-proxy");
  });

  it("DOCKER_PROXY_IMAGE with a registry port still gets the explicit java tag", () => {
    process.env.DOCKER_PROXY_IMAGE = "localhost:5000/mc-proxy:latest";
    try {
      expect(buildContainerSpec(server({ version: "3.4.0" })).Image).toBe("localhost:5000/mc-proxy:java21");
    } finally {
      delete process.env.DOCKER_PROXY_IMAGE;
    }
  });
});

describe("rollout migration", () => {
  const dirs = readdirSync(join(root, "prisma/migrations")).filter((d) => d !== "migration_lock.toml").sort();
  const dir = "20270101000100_proxy_pinned_spec_recreate";
  it("exists and sorts after the wallet and proxy-cache migrations, is data only and touches only Docker proxies", () => {
    expect(dirs).toContain(dir);
    expect(dir > "20270101000000_wallet_transfers").toBe(true);
    expect(dir > "20261229000000_proxy_bungeecord_version_cache").toBe(true);
    const sql = read(`prisma/migrations/${dir}/migration.sql`);
    const code = sql.replace(/^--.*$/gm, "");
    expect(code).not.toMatch(/\b(CREATE|ALTER|DROP|DELETE|INSERT|TRUNCATE)\b/i);
    expect(code).toContain('UPDATE "Server" SET "startupDirty" = true');
    expect(code).toContain(`"software" IN ('VELOCITY', 'BUNGEECORD')`);
    expect(code).toContain(`"provisioner" = 'DOCKER'`);
  });
});

describe("locked proxy preview", () => {
  it("says the shop owner has not enabled it (EN and AR)", async () => {
    const { translate } = await import("@/lib/i18n-dict");
    expect(translate("en", "cfg.proxyLocked")).toMatch(/shop owner/);
    expect(translate("ar", "cfg.proxyLocked")).toMatch(/مالك المتجر/);
    expect(translate("ar", "cfg.proxyVelocityVersion")).not.toBe("cfg.proxyVelocityVersion");
  });
});
