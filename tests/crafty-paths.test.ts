import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { craftyLocalDir, hasLocalRoot, serverRoot } from "@/lib/paths";
import { serverDataDir } from "@/lib/server-paths";
import { evaluateProvisioning } from "@/lib/servers";

afterEach(() => {
  delete process.env.CRAFTY_SERVERS_DIR;
  delete process.env.CRAFTY_URL;
  delete process.env.CRAFTY_API_TOKEN;
});

describe("Crafty server roots", () => {
  it("uses Crafty's mounted folder only when it exists", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "crafty-dir-"));
    fs.mkdirSync(path.join(base, "abc-123"));
    process.env.CRAFTY_SERVERS_DIR = base;
    const s = { id: "site1", slug: null, provisioner: "CRAFTY", craftyId: "abc-123" };
    expect(craftyLocalDir("abc-123")).toBe(path.join(base, "abc-123"));
    expect(serverRoot(s)).toBe(path.join(base, "abc-123"));
    expect(hasLocalRoot(s)).toBe(true);
    expect(hasLocalRoot({ ...s, craftyId: "missing" })).toBe(false);
    expect(serverRoot({ ...s, craftyId: "missing" })).toBe(serverDataDir({ id: "site1" }));
    expect(craftyLocalDir("../etc")).toBeNull();
    fs.rmSync(base, { recursive: true });
  });
  it("keeps local modes on the panel data dir and remote modes off the filesystem", () => {
    expect(serverRoot({ id: "x", slug: null, provisioner: "DOCKER" })).toBe(serverDataDir({ id: "x" }));
    expect(hasLocalRoot({ id: "x", slug: null, provisioner: "MOCK" })).toBe(true);
    expect(hasLocalRoot({ id: "x", slug: null, provisioner: "PTERODACTYL" })).toBe(false);
    expect(hasLocalRoot({ id: "x", slug: null, provisioner: "CRAFTY", craftyId: "a" })).toBe(false);
  });
});

describe("evaluateProvisioning", () => {
  it("blocks CRAFTY nodes without CRAFTY_URL / token but never gates Docker on Crafty", () => {
    expect(evaluateProvisioning({ provisioner: "CRAFTY" }, { craftyConfigured: false, dockerReachable: true }).ok).toBe(false);
    expect(evaluateProvisioning({ provisioner: "CRAFTY" }, { craftyConfigured: true, dockerReachable: false })).toEqual({ ok: true });
    expect(evaluateProvisioning({ provisioner: "DOCKER" }, { craftyConfigured: false, dockerReachable: true })).toEqual({ ok: true });
    expect(evaluateProvisioning(null, { craftyConfigured: true, dockerReachable: true }).ok).toBe(false);
  });
  it("requires a reachable Docker daemon for DOCKER nodes", () => {
    const r = evaluateProvisioning({ provisioner: "DOCKER" }, { craftyConfigured: true, dockerReachable: false });
    expect(r.ok).toBe(false);
  });
  it("rejects listing-only EXTERNAL nodes", () => {
    expect(evaluateProvisioning({ provisioner: "EXTERNAL" }, { craftyConfigured: true, dockerReachable: true }).ok).toBe(false);
  });
});
