import { afterEach, beforeEach, describe, expect, it } from "vitest";
import path from "node:path";
import { resolveServerPaths, serverContainerName, serverDataDir } from "@/lib/server-paths";
import { hasLocalRoot, serverRoot } from "@/lib/paths";

const saved = { ...process.env };
beforeEach(() => {
  process.env.SERVERS_DATA_DIR = "/DATA/AppData/driftpvp-servers";
  delete process.env.HOST_SERVERS_DIR;
});
afterEach(() => {
  process.env = { ...saved };
});

describe("server path resolver", () => {
  it("new servers use customer_<slug> and driftpvp_customer_<slug>", () => {
    const p = resolveServerPaths({ id: "cm123", slug: "my_world" });
    expect(p.folderName).toBe("customer_my_world");
    expect(p.dataDir).toBe(path.join("/DATA/AppData/driftpvp-servers", "customer_my_world"));
    expect(p.hostDataDir).toBe("/DATA/AppData/driftpvp-servers/customer_my_world");
    expect(p.containerName).toBe("driftpvp_customer_my_world");
    expect(p.dataDir).not.toContain("cm123");
  });
  it("legacy rows (no slug) keep the id folder and mc-<id> container", () => {
    const p = resolveServerPaths({ id: "cm123", slug: null });
    expect(p.folderName).toBe("cm123");
    expect(p.dataDir).toBe(path.join("/DATA/AppData/driftpvp-servers", "cm123"));
    expect(p.containerName).toBe("mc-cm123");
    expect(resolveServerPaths({ id: "cm123" }).containerName).toBe("mc-cm123");
  });
  it("HOST_SERVERS_DIR only changes the bind-mount source", () => {
    process.env.HOST_SERVERS_DIR = "/mnt/host/servers";
    const p = resolveServerPaths({ id: "x", slug: "abc" });
    expect(p.hostDataDir).toBe("/mnt/host/servers/customer_abc");
    expect(p.dataDir).toBe(path.join("/DATA/AppData/driftpvp-servers", "customer_abc"));
  });
  it("helpers and paths.ts agree", () => {
    expect(serverDataDir({ id: "i", slug: "abc" })).toBe(serverRoot({ id: "i", slug: "abc", provisioner: "DOCKER" }));
    expect(serverContainerName({ id: "i", slug: "abc" })).toBe("driftpvp_customer_abc");
    expect(hasLocalRoot({ id: "i", slug: "abc", provisioner: "DOCKER" })).toBe(true);
  });
});
