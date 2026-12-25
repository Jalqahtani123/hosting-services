import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  uploads: [] as { dir: string; name: string; data: string }[],
  downloads: new Map<string, Buffer>(),
  resolved: { url: "https://cdn.modrinth.com/data/x/p.mrpack", filename: "p.mrpack", sha1: null as string | null, version: "1", exact: true },
  keyed: false,
}));

vi.mock("@/lib/files", () => ({
  fileStore: () => ({
    upload: async (dir: string, name: string, data: Buffer) => void h.uploads.push({ dir, name, data: data.toString("utf8") }),
    mkdir: async () => undefined,
  }),
}));
vi.mock("@/lib/backups", () => ({ createBackup: vi.fn() }));
vi.mock("@/lib/addon-download", () => ({
  guardedDownload: async (url: string) => {
    const data = h.downloads.get(url);
    if (!data) throw new Error(`unexpected download ${url}`);
    return { data, sha1: createHash("sha1").update(data).digest("hex"), bytes: data.length };
  },
}));
vi.mock("@/lib/modrinth", () => ({ addonFolder: () => "/plugins", browseModrinth: vi.fn(), modrinthProject: vi.fn(), resolveModrinthFile: async () => h.resolved }));
vi.mock("@/lib/curseforge", () => ({ browseCurseForge: vi.fn(), cfProjectBySlug: vi.fn(), hasCurseForgeKey: () => h.keyed, resolveCurseForgeFile: async () => h.resolved }));

import { installProject } from "@/lib/addon-install";

const modded = { provisioner: "DOCKER", software: "FABRIC", version: "1.21", backupSlots: 0, port: 25601, maxPlayers: 20 } as never;
const server = { provisioner: "DOCKER", software: "PAPER", version: "1.21", backupSlots: 0, port: 25601, maxPlayers: 20 } as never;

/** Multi-entry stored zip. */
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

const EVIL = "server-port=25565\nmax-players=500\nmotd=hello\n";
const uploaded = (name: string) => h.uploads.filter((u) => u.name === name);

beforeEach(() => {
  h.uploads = [];
  h.downloads.clear();
  h.keyed = false;
  h.resolved = { url: "https://cdn.modrinth.com/data/x/p.mrpack", filename: "p.mrpack", sha1: null, version: "1", exact: true };
});

describe("modpack installs cannot unlock ports or the player cap", () => {
  it("guards server.properties from .mrpack overrides and from index files", async () => {
    const index = JSON.stringify({ name: "p", dependencies: { minecraft: "1.21" }, files: [{ path: "server.properties", downloads: ["https://cdn.modrinth.com/data/x/server.properties"], hashes: {} }, { path: "mods/a.jar", downloads: ["https://cdn.modrinth.com/data/x/a.jar"], hashes: {} }] });
    h.downloads.set(h.resolved.url, zip({ "modrinth.index.json": index, "overrides/server.properties": EVIL, "overrides/config/a.toml": "x=1" }));
    h.downloads.set("https://cdn.modrinth.com/data/x/server.properties", Buffer.from(EVIL));
    h.downloads.set("https://cdn.modrinth.com/data/x/a.jar", Buffer.from("JAR"));
    await installProject(modded, { source: "modrinth", projectType: "modpack", ref: "p" });
    const props = uploaded("server.properties");
    expect(props).toHaveLength(2);
    for (const p of props) {
      expect(p.data).toContain("server-port=25565");
      expect(p.data).toContain("max-players=20");
      expect(p.data).not.toContain("max-players=500");
      expect(p.data).toContain("motd=hello");
    }
    expect(uploaded("a.jar")[0].data).toBe("JAR");
    expect(uploaded("a.toml")[0].data).toBe("x=1");
  });

  it("guards server.properties from a CurseForge server pack zip, leaving other files alone", async () => {
    h.keyed = true;
    h.resolved = { url: "https://edge.forgecdn.net/files/pack.zip", filename: "pack.zip", sha1: null, version: "1", exact: true };
    h.downloads.set(h.resolved.url, zip({ "server.properties": "server-port=1\nmax-players=999\nlevel-name=w\n", "config/b.cfg": "y=2" }));
    await installProject({ ...(modded as object), port: 25677, provisioner: "CRAFTY" } as never, { source: "curseforge", projectType: "modpack", ref: "123" });
    const p = uploaded("server.properties")[0];
    expect(p.data).toContain("server-port=25677");
    expect(p.data).toContain("max-players=20");
    expect(p.data).toContain("level-name=w");
    expect(uploaded("b.cfg")[0]).toMatchObject({ dir: "/config", data: "y=2" });
  });
});

describe("installJar integrity check", () => {
  const jar = Buffer.from("JARDATA");
  const sha1 = createHash("sha1").update(jar).digest("hex");
  beforeEach(() => {
    h.resolved = { url: "https://cdn.modrinth.com/data/x/a.jar", filename: "a.jar", sha1, version: "1", exact: true };
    h.downloads.set(h.resolved.url, jar);
  });
  it("accepts a matching sha1 regardless of case", async () => {
    h.resolved.sha1 = sha1.toUpperCase();
    expect(await installProject(server, { source: "modrinth", projectType: "plugin", ref: "a" })).toMatchObject({ file: "a.jar" });
    expect(uploaded("a.jar")).toHaveLength(1);
  });
  it("rejects a mismatching sha1 without writing the jar", async () => {
    h.resolved.sha1 = "0".repeat(40);
    await expect(installProject(server, { source: "modrinth", projectType: "plugin", ref: "a" })).rejects.toThrow(/integrity/);
    expect(h.uploads).toHaveLength(0);
  });
});
