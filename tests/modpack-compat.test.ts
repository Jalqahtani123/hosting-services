import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  uploads: [] as { dir: string; name: string }[],
  downloads: new Map<string, Buffer>(),
  backups: 0,
}));

vi.mock("@/lib/files", () => ({
  fileStore: () => ({
    upload: async (dir: string, name: string) => void h.uploads.push({ dir, name }),
    mkdir: async () => undefined,
  }),
}));
vi.mock("@/lib/backups", () => ({ createBackup: async () => void h.backups++ }));
vi.mock("@/lib/addon-download", () => ({
  guardedDownload: async (url: string) => {
    const data = h.downloads.get(url);
    if (!data) throw new Error(`unexpected download ${url}`);
    return { data, sha1: createHash("sha1").update(data).digest("hex"), bytes: data.length };
  },
}));
const resolved = { url: "https://cdn.modrinth.com/data/x/p.mrpack", filename: "p.mrpack", sha1: null, version: "1", exact: true };
vi.mock("@/lib/modrinth", () => ({ addonFolder: () => "/mods", browseModrinth: vi.fn(), modrinthProject: vi.fn(), resolveModrinthFile: async () => resolved }));
vi.mock("@/lib/curseforge", () => ({ browseCurseForge: vi.fn(), cfProjectBySlug: vi.fn(), hasCurseForgeKey: () => true, resolveCurseForgeFile: async () => ({ ...resolved, url: "https://edge.forgecdn.net/files/pack.zip", filename: "pack.zip" }) }));

import { installProject } from "@/lib/addon-install";
import { planMrpack } from "@/lib/mrpack";
import { assertPackCompatible, InstallError, installMessage, loaderFromCurseManifest, loaderFromDependencies } from "@/lib/modpack-compat";
import { DICT } from "@/lib/i18n-dict";

function zip(entries: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const cds: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const data = Buffer.from(text);
    const nm = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nm.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nm.length, 28);
    cd.writeUInt32LE(offset, 42);
    const l = Buffer.concat([local, nm, data]);
    locals.push(l);
    cds.push(Buffer.concat([cd, nm]));
    offset += l.length;
  }
  const cdAll = Buffer.concat(cds);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(cds.length, 8);
  eocd.writeUInt16LE(cds.length, 10);
  eocd.writeUInt32LE(cdAll.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdAll, eocd]);
}

const srv = (software: string, version = "1.21.1") => ({ provisioner: "DOCKER", software, version, backupSlots: 1, port: 25601, maxPlayers: 20 }) as never;
const mrpack = (deps: Record<string, string>, files: object[] = []) => zip({ "modrinth.index.json": JSON.stringify({ name: "p", dependencies: deps, files }) });
const install = (s: never) => installProject(s, { source: "modrinth", projectType: "modpack", ref: "p" });

beforeEach(() => {
  h.uploads = [];
  h.backups = 0;
  h.downloads.clear();
});

describe("loader parsing", () => {
  it("reads each loader from Modrinth dependencies", () => {
    expect(loaderFromDependencies({ minecraft: "1.21", "fabric-loader": "0.16.0" })).toEqual({ loader: "fabric", loaderVersion: "0.16.0" });
    expect(loaderFromDependencies({ forge: "52.0.0" }).loader).toBe("forge");
    expect(loaderFromDependencies({ neoforge: "21.1.1" }).loader).toBe("neoforge");
    expect(loaderFromDependencies({ "quilt-loader": "0.26" }).loader).toBe("quilt");
    expect(loaderFromDependencies({ minecraft: "1.21" }).loader).toBeNull();
  });
  it("puts loader, version and Minecraft version in the mrpack plan", () => {
    const plan = planMrpack(mrpack({ minecraft: "1.21.1", neoforge: "21.1.5" }));
    expect(plan).toMatchObject({ mcVersion: "1.21.1", loader: "neoforge", loaderVersion: "21.1.5" });
  });
  it("reads a CurseForge manifest", () => {
    expect(loaderFromCurseManifest({ minecraft: { version: "1.20.1", modLoaders: [{ id: "forge-47.2.0", primary: true }] } })).toEqual({ loader: "forge", loaderVersion: "47.2.0", mcVersion: "1.20.1" });
    expect(loaderFromCurseManifest({}).loader).toBeNull();
  });
});

describe("mismatch rejection happens before anything is written", () => {
  it("rejects a Fabric pack on a Forge server, naming loader and version", async () => {
    h.downloads.set(resolved.url, mrpack({ minecraft: "1.21.1", "fabric-loader": "0.16.0" }));
    const err = await install(srv("FORGE")).catch((e) => e);
    expect(err).toBeInstanceOf(InstallError);
    expect(err).toMatchObject({ key: "modpack.err.wrongLoader", vars: { loader: "Fabric", mc: "1.21.1" } });
    expect(h.uploads).toHaveLength(0);
    expect(h.backups).toBe(0);
  });
  it("rejects any modpack on Paper or Vanilla before downloading", async () => {
    for (const sw of ["PAPER", "VANILLA"]) await expect(install(srv(sw))).rejects.toMatchObject({ key: "modpack.err.needsModded" });
    expect(h.uploads).toHaveLength(0);
  });
  it("rejects a different Minecraft line, only warns on a different patch", () => {
    expect(() => assertPackCompatible({ loader: "fabric", loaderVersion: null, mcVersion: "1.20.1" }, { software: "FABRIC", version: "1.21.1" })).toThrow(InstallError);
    expect(assertPackCompatible({ loader: "fabric", loaderVersion: null, mcVersion: "1.21" }, { software: "FABRIC", version: "1.21.1" }).warning?.key).toBe("modpack.warn.patch");
    expect(assertPackCompatible({ loader: "fabric", loaderVersion: null, mcVersion: "1.21.1" }, { software: "FABRIC", version: "1.21.1" }).warning).toBeNull();
  });
  it("rejects Quilt packs as unavailable", () => {
    expect(() => assertPackCompatible({ loader: "quilt", loaderVersion: null, mcVersion: "1.21" }, { software: "FABRIC", version: "1.21" })).toThrow(expect.objectContaining({ key: "modpack.err.loaderUnavailable" }));
  });
  it("installs a matching pack and reports counts", async () => {
    h.downloads.set(resolved.url, mrpack({ minecraft: "1.21.1", "fabric-loader": "0.16.0" }));
    const out = await install(srv("FABRIC"));
    expect(out).toMatchObject({ installed: 0, skipped: 0, warning: null });
    expect(h.backups).toBe(1);
  });
});

describe("more compatibility cases", () => {
  it("rejects a Forge pack on NeoForge and the reverse", () => {
    const pack = (loader: "forge" | "neoforge") => ({ loader, loaderVersion: null, mcVersion: "1.21.1" });
    expect(() => assertPackCompatible(pack("forge"), { software: "NEOFORGE", version: "1.21.1" })).toThrow(expect.objectContaining({ key: "modpack.err.wrongLoader", vars: expect.objectContaining({ loader: "Forge" }) }));
    expect(() => assertPackCompatible(pack("neoforge"), { software: "FORGE", version: "1.21.1" })).toThrow(expect.objectContaining({ key: "modpack.err.wrongLoader", vars: expect.objectContaining({ loader: "NeoForge" }) }));
  });
  it("lets a pack with no declared loader install on a modded server", async () => {
    h.downloads.set(resolved.url, mrpack({ minecraft: "1.21.1" }));
    await expect(install(srv("NEOFORGE"))).resolves.toMatchObject({ skipped: 0 });
  });
  it("applies wrongVersion and the patch warning to CurseForge zips", async () => {
    const cf = (v: string) => zip({ "manifest.json": JSON.stringify({ minecraft: { version: v, modLoaders: [{ id: "fabric-0.16.0", primary: true }] } }), "mods/a.jar": "A" });
    const req = { source: "curseforge", projectType: "modpack", ref: "1" } as const;
    h.downloads.set("https://edge.forgecdn.net/files/pack.zip", cf("1.20.1"));
    await expect(installProject(srv("FABRIC", "1.21.1"), req)).rejects.toMatchObject({ key: "modpack.err.wrongVersion", vars: { mc: "1.20.1", current: "1.21.1" } });
    expect(h.uploads).toHaveLength(0);
    h.downloads.set("https://edge.forgecdn.net/files/pack.zip", cf("1.21"));
    const out = await installProject(srv("FABRIC", "1.21.1"), req);
    expect(out.warning?.key).toBe("modpack.warn.patch");
  });
});

describe("client-only skipping", () => {
  it("skips client-only override folders in a .mrpack and counts them", async () => {
    h.downloads.set(resolved.url, zip({
      "modrinth.index.json": JSON.stringify({ name: "p", dependencies: { minecraft: "1.21.1", "fabric-loader": "0.16.0" }, files: [] }),
      "overrides/config/a.toml": "x",
      "overrides/resourcepacks/r.zip": "R",
      "server-overrides/shaderpacks/s.zip": "S",
    }));
    const out = await install(srv("FABRIC"));
    expect(out).toMatchObject({ installed: 1, skipped: 2 });
    expect(h.uploads.map((u) => u.name)).toEqual(["a.toml"]);
  });
  it("does not create or count skipped directory entries in a CurseForge zip", async () => {
    h.downloads.set("https://edge.forgecdn.net/files/pack.zip", zip({
      "mods/a.jar": "A",
      "resourcepacks/": "",
      "resourcepacks/r.zip": "R",
    }));
    const out = await installProject(srv("FABRIC"), { source: "curseforge", projectType: "modpack", ref: "1" });
    expect(out).toMatchObject({ installed: 1, skipped: 1 });
    expect(h.uploads.map((u) => u.name)).toEqual(["a.jar"]);
  });
});

describe("client-only skipping (index files)", () => {
  it("skips Modrinth files with env.server unsupported and counts them", async () => {
    const files = [
      { path: "mods/server.jar", downloads: ["https://cdn.modrinth.com/data/x/server.jar"], hashes: {} },
      { path: "mods/client.jar", downloads: ["https://cdn.modrinth.com/data/x/client.jar"], hashes: {}, env: { client: "required", server: "unsupported" } },
    ];
    h.downloads.set(resolved.url, mrpack({ minecraft: "1.21.1", "fabric-loader": "0.16.0" }, files));
    h.downloads.set("https://cdn.modrinth.com/data/x/server.jar", Buffer.from("S"));
    const out = await install(srv("FABRIC"));
    expect(out).toMatchObject({ installed: 1, skipped: 1 });
    expect(h.uploads.map((u) => u.name)).toEqual(["server.jar"]);
  });
  it("drops resourcepacks and shaderpacks from a CurseForge zip", async () => {
    h.downloads.set("https://edge.forgecdn.net/files/pack.zip", zip({
      "manifest.json": JSON.stringify({ minecraft: { version: "1.21.1", modLoaders: [{ id: "fabric-0.16.0", primary: true }] } }),
      "mods/a.jar": "A",
      "resourcepacks/r.zip": "R",
      "shaderpacks/s.zip": "S",
    }));
    const out = await installProject(srv("FABRIC"), { source: "curseforge", projectType: "modpack", ref: "1" });
    expect(out).toMatchObject({ installed: 2, skipped: 2 });
    expect(h.uploads.map((u) => u.name).sort()).toEqual(["a.jar", "manifest.json"]);
  });
  it("rejects a CurseForge zip whose manifest names another loader", async () => {
    h.downloads.set("https://edge.forgecdn.net/files/pack.zip", zip({ "manifest.json": JSON.stringify({ minecraft: { version: "1.20.1", modLoaders: [{ id: "forge-47.2.0", primary: true }] } }) }));
    await expect(installProject(srv("FABRIC"), { source: "curseforge", projectType: "modpack", ref: "1" })).rejects.toMatchObject({ key: "modpack.err.wrongLoader" });
    expect(h.uploads).toHaveLength(0);
  });
});

describe("EN/AR parity", () => {
  const keys = Object.keys(DICT).filter((k) => /^(modpack|addon)\./.test(k));
  const vars = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
  it("has every install key in both languages with matching placeholders", () => {
    expect(keys.length).toBeGreaterThan(10);
    for (const k of keys) {
      expect(DICT[k].ar, k).toMatch(/[\u0600-\u06FF]/);
      expect(vars(DICT[k].ar), k).toBe(vars(DICT[k].en));
    }
  });
  it("every InstallError key used exists", () => {
    for (const k of ["modpack.err.needsModded", "modpack.err.wrongLoader", "modpack.err.loaderUnavailable", "modpack.err.wrongVersion", "modpack.warn.patch"]) expect(DICT[k]).toBeDefined();
  });
  it("summarises installed and skipped counts in both languages", () => {
    const done = { file: "p.mrpack", exact: true, installed: 12, skipped: 3, warning: null };
    expect(installMessage("en", done)).toContain("12 files added, 3 client-only files skipped");
    expect(installMessage("ar", done)).toMatch(/12.*3/);
  });
});
