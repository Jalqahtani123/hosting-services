import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { craftyLocalDir, hasLocalRoot, serverDir, serverRoot } from "@/lib/paths";
import { provisioningReady } from "@/lib/servers";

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
    const s = { id: "site1", provisioner: "CRAFTY", craftyId: "abc-123" };
    expect(craftyLocalDir("abc-123")).toBe(path.join(base, "abc-123"));
    expect(serverRoot(s)).toBe(path.join(base, "abc-123"));
    expect(hasLocalRoot(s)).toBe(true);
    expect(hasLocalRoot({ ...s, craftyId: "missing" })).toBe(false);
    expect(serverRoot({ ...s, craftyId: "missing" })).toBe(serverDir("site1"));
    expect(craftyLocalDir("../etc")).toBeNull();
    fs.rmSync(base, { recursive: true });
  });
  it("keeps local modes on the panel data dir and remote modes off the filesystem", () => {
    expect(serverRoot({ id: "x", provisioner: "DOCKER" })).toBe(serverDir("x"));
    expect(hasLocalRoot({ id: "x", provisioner: "MOCK" })).toBe(true);
    expect(hasLocalRoot({ id: "x", provisioner: "PTERODACTYL" })).toBe(false);
    expect(hasLocalRoot({ id: "x", provisioner: "CRAFTY", craftyId: "a" })).toBe(false);
  });
});

describe("provisioningReady", () => {
  it("blocks CRAFTY nodes without CRAFTY_URL / token", () => {
    const r = provisioningReady({ provisioner: "CRAFTY" });
    expect(r.ok).toBe(false);
    process.env.CRAFTY_URL = "http://x";
    process.env.CRAFTY_API_TOKEN = "t";
    expect(provisioningReady({ provisioner: "CRAFTY" })).toEqual({ ok: true });
    expect(provisioningReady({ provisioner: "DOCKER" })).toEqual({ ok: true });
    expect(provisioningReady(null).ok).toBe(false);
  });
});
