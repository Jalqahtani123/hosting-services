import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import zlib from "node:zlib";
import type { Server } from "@prisma/client";

const uploads: { dir: string; name: string; data: Buffer; extract?: boolean }[] = [];
vi.mock("@/lib/files", () => ({
  fileStore: () => ({ mkdir: async () => undefined, upload: async (dir: string, name: string, data: Buffer, extract?: boolean) => void uploads.push({ dir, name, data, extract }) }),
}));
vi.mock("@/lib/backups", () => ({ createBackup: vi.fn(async () => ({})) }));

import { CATEGORIES, CURATED_CURSEFORGE, addonTabLabel, checkDownloadUrl, curatedFor, effectiveType, looksLikeLink, parseProjectUrl, projectTypesFor, safeFileName } from "@/lib/addon-sources";
import { browseModrinth } from "@/lib/modrinth";
import { browseCurseForge, mapCfMod, resolveCurseForgeFile } from "@/lib/curseforge";
import { browseAddons, installProject, resolveResourcePack } from "@/lib/addon-install";
import { planMrpack, readZip, safeRelPath } from "@/lib/mrpack";
import { packProperties } from "@/lib/resource-pack";

const server = (over: Partial<Server> = {}) => ({ id: "s1", software: "PAPER", version: "1.21.4", provisioner: "DOCKER", backupSlots: 1, ...over }) as Server;

type Call = { url: string; headers: Record<string, string> };
let calls: Call[] = [];

function mockFetch(handler: (url: string) => Response | Promise<Response>) {
  calls = [];
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    return handler(url);
  });
}
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const bytes = (b: Buffer, status = 200) => new Response(new Uint8Array(b), { status });
const ZIP = Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.from("fake pack contents")]);
const sha1 = (b: Buffer) => createHash("sha1").update(b).digest("hex");

/** Builds a deflated zip in memory (CRC left zero, the reader doesn't check it). */
function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const comp = zlib.deflateRawSync(raw);
    const n = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    parts.push(lh, n, comp);
    central.push(ch, n);
    offset += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

beforeEach(() => {
  uploads.length = 0;
  delete process.env.CURSEFORGE_API_KEY;
});
afterEach(() => vi.unstubAllGlobals());

describe("tab labels and types", () => {
  it("names the add-ons tab for what the server runs", () => {
    expect(["PAPER", "PURPUR", "SPIGOT"].map(addonTabLabel)).toEqual(["Plugins", "Plugins", "Plugins"]);
    expect(["FABRIC", "FORGE", "NEOFORGE"].map(addonTabLabel)).toEqual(Array(3).fill("Mods & Modpacks"));
    expect(["VELOCITY", "BUNGEECORD"].map(addonTabLabel)).toEqual(["Plugins", "Plugins"]);
    expect(projectTypesFor("FABRIC")).toEqual(["mod", "modpack"]);
    expect(CATEGORIES.map((c) => c.label)).toEqual(["Popular", "Performance", "Admin & Protection", "World & Gameplay", "Modpacks"]);
    expect(effectiveType("mod", "modpacks", "FABRIC")).toBe("modpack");
    expect(effectiveType("plugin", "modpacks", "PAPER")).toBe("plugin");
  });
});

describe("pasted links", () => {
  it("parses Modrinth and CurseForge project URLs", () => {
    expect(parseProjectUrl("https://modrinth.com/plugin/luckperms")).toEqual({ source: "modrinth", slug: "luckperms", projectType: "plugin" });
    expect(parseProjectUrl("https://modrinth.com/modpack/fabulously-optimized/versions")).toMatchObject({ projectType: "modpack" });
    expect(parseProjectUrl("https://www.curseforge.com/minecraft/mc-mods/jei")).toEqual({ source: "curseforge", slug: "jei", projectType: "mod" });
    expect(parseProjectUrl("https://www.curseforge.com/minecraft/bukkit-plugins/worldedit")).toMatchObject({ projectType: "plugin" });
    expect(parseProjectUrl("https://www.curseforge.com/minecraft/texture-packs/faithful-32x")).toMatchObject({ projectType: "resourcepack" });
    expect(parseProjectUrl("https://evil.example.com/plugin/x")).toBeNull();
    expect(parseProjectUrl("https://modrinth.com/user/someone")).toBeNull();
    expect(parseProjectUrl("not a url")).toBeNull();
    expect(looksLikeLink(" https://modrinth.com/mod/x")).toBe(true);
    expect(looksLikeLink("homes")).toBe(false);
  });
});

describe("download safety", () => {
  it("allows only known https hosts and expected extensions", () => {
    expect(checkDownloadUrl("https://cdn.modrinth.com/data/a/versions/b/x.jar", [".jar"]).ok).toBe(true);
    expect(checkDownloadUrl("https://cdn.modrinth.com/data/a/versions/b/%E0%A4%A.jar", [".jar"])).toEqual({ ok: false, reason: "That download link is not valid" });
    expect(checkDownloadUrl("https://edge.forgecdn.net/files/1/2/x.zip", [".zip"]).ok).toBe(true);
    expect(checkDownloadUrl("https://mediafilez.forgecdn.net/files/1/2/x.jar", [".jar"]).ok).toBe(true);
    expect(checkDownloadUrl("http://cdn.modrinth.com/x.jar", [".jar"]).ok).toBe(false);
    expect(checkDownloadUrl("https://169.254.169.254/x.jar", [".jar"]).ok).toBe(false);
    expect(checkDownloadUrl("https://cdn.modrinth.com.evil.com/x.jar", [".jar"]).ok).toBe(false);
    expect(checkDownloadUrl("https://cdn.modrinth.com/x.exe", [".jar"]).ok).toBe(false);
    expect(checkDownloadUrl("https://u:p@cdn.modrinth.com/x.jar", [".jar"]).ok).toBe(false);
  });
  it("accepts only plain file names", () => {
    expect(safeFileName("LuckPerms-5.4.jar", [".jar"])).toBe("LuckPerms-5.4.jar");
    expect(safeFileName("../x.jar", [".jar"])).toBeNull();
    expect(safeFileName("a/b.jar", [".jar"])).toBeNull();
    expect(safeFileName("x.exe", [".jar"])).toBeNull();
    expect(safeRelPath("mods/a.jar")).toBe("mods/a.jar");
    expect(safeRelPath("../etc/passwd")).toBeNull();
    expect(safeRelPath("/abs")).toBeNull();
  });
});

describe("built-in CurseForge catalog", () => {
  it("covers plugins, mods, modpacks and resource packs, sorted by downloads", () => {
    for (const projectType of ["plugin", "mod", "modpack", "resourcepack"] as const) {
      const list = curatedFor({ projectType, category: "popular", query: "", software: projectType === "plugin" ? "PAPER" : "FABRIC" });
      expect(list.length).toBeGreaterThanOrEqual(5);
      expect(list.every((p) => p.source === "curseforge" && p.projectType === projectType && p.url.startsWith("https://www.curseforge.com/minecraft/"))).toBe(true);
      expect(list.map((p) => p.downloads)).toEqual([...list.map((p) => p.downloads)].sort((a, b) => b - a));
    }
  });
  it("filters by loader, category and query", () => {
    const forge = curatedFor({ projectType: "mod", category: "popular", query: "", software: "FORGE" });
    expect(forge.some((p) => p.slug === "fabric-api")).toBe(false);
    expect(curatedFor({ projectType: "plugin", category: "performance", query: "", software: "PAPER" }).map((p) => p.slug)).toContain("spark");
    expect(curatedFor({ projectType: "plugin", category: "popular", query: "luck", software: "PAPER" }).map((p) => p.slug)).toEqual(["luckperms"]);
  });
  it("every entry has a Modrinth mirror and a unique slug per type", () => {
    expect(CURATED_CURSEFORGE.every((p) => !!p.mirror)).toBe(true);
    expect(new Set(CURATED_CURSEFORGE.map((p) => `${p.projectType}:${p.slug}`)).size).toBe(CURATED_CURSEFORGE.length);
  });
});

describe("Modrinth search mapping", () => {
  const hit = (slug: string, extra = {}) => ({ slug, title: slug.toUpperCase(), description: "A decent description", downloads: 5000, icon_url: null, server_side: "required", client_side: "unsupported", date_modified: "2026-01-01T00:00:00Z", ...extra });

  it.each([
    ["plugin", "PAPER", ["categories:paper"], ["project_type:plugin"]],
    ["mod", "FABRIC", ["categories:fabric"], ["project_type:mod"]],
    ["modpack", "NEOFORGE", ["categories:neoforge", "project_type:modpack"], []],
    ["resourcepack", "PAPER", ["project_type:resourcepack"], ["categories:paper"]],
  ] as const)("%s search uses downloads sort, MC version and the right facets", async (projectType, software, has, hasNot) => {
    mockFetch(() => json({ hits: [hit("a"), hit("b", { downloads: 9000 })] }));
    const out = await browseModrinth({ projectType, category: "popular", query: "", software, mcVersion: "1.21.4" });
    const url = decodeURIComponent(calls[0].url);
    expect(url).toContain("https://api.modrinth.com/v2/search");
    expect(url).toContain("index=downloads");
    expect(url).toContain("versions:1.21.4");
    for (const f of has) expect(url).toContain(f);
    for (const f of hasNot) expect(url).not.toContain(f);
    expect(out.map((p) => p.slug)).toEqual(["b", "a"]);
    expect(out[0]).toMatchObject({ source: "modrinth", projectType, ref: "b", url: `https://modrinth.com/${projectType}/b` });
  });

  it("adds category facets and drops client-only plugins", async () => {
    mockFetch(() => json({ hits: [hit("sodium"), hit("ok")] }));
    const out = await browseModrinth({ projectType: "mod", category: "performance", query: "", software: "FABRIC", mcVersion: "1.21.4" });
    expect(decodeURIComponent(calls[0].url)).toContain("categories:optimization");
    expect(out.map((p) => p.slug)).toEqual(["ok"]);
  });

  it("Vanilla has nothing to search for plugins", async () => {
    mockFetch(() => json({ hits: [] }));
    expect(await browseModrinth({ projectType: "plugin", category: "popular", query: "", software: "VANILLA", mcVersion: "1.21.4" })).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

describe("CurseForge live API", () => {
  const mod = { id: 42, name: "Cool Mod", slug: "cool-mod", summary: "Does cool things", downloadCount: 1234, logo: { thumbnailUrl: "https://media.forgecdn.net/a.png" }, dateModified: "2026-02-02T00:00:00Z", authors: [{ name: "Bob" }], categories: [{ name: "Tech" }] };

  it("maps classes, loader and sends the key only as a header", async () => {
    process.env.CURSEFORGE_API_KEY = "secret-key";
    mockFetch(() => json({ data: [mod] }));
    const out = await browseCurseForge({ projectType: "modpack", category: "popular", query: "pack", software: "FORGE", mcVersion: "1.20.1" });
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe("https://api.curseforge.com/v1/mods/search");
    expect(url.searchParams.get("classId")).toBe("4471");
    expect(url.searchParams.get("modLoaderType")).toBe("1");
    expect(url.searchParams.get("gameVersion")).toBe("1.20.1");
    expect(url.searchParams.get("sortField")).toBe("6");
    expect(calls[0].headers["x-api-key"]).toBe("secret-key");
    expect(calls[0].url).not.toContain("secret-key");
    expect(out[0]).toMatchObject({ source: "curseforge", projectType: "modpack", ref: "42", title: "Cool Mod", author: "Bob", downloads: 1234 });
    expect(JSON.stringify(out)).not.toContain("secret-key");
  });

  it("plugins use the Bukkit class and no loader; resource packs use class 12", async () => {
    process.env.CURSEFORGE_API_KEY = "k";
    mockFetch(() => json({ data: [] }));
    await browseCurseForge({ projectType: "plugin", category: "popular", query: "", software: "PAPER", mcVersion: "1.21.4" });
    await browseCurseForge({ projectType: "resourcepack", category: "popular", query: "", software: "FABRIC", mcVersion: "1.21.4" });
    expect(new URL(calls[0].url).searchParams.get("classId")).toBe("5");
    expect(new URL(calls[0].url).searchParams.has("modLoaderType")).toBe(false);
    expect(new URL(calls[1].url).searchParams.get("classId")).toBe("12");
    expect(new URL(calls[1].url).searchParams.has("modLoaderType")).toBe(false);
  });

  it("without a key it serves the curated catalog and never calls the API", async () => {
    mockFetch(() => json({}));
    const out = await browseCurseForge({ projectType: "mod", category: "popular", query: "", software: "FABRIC", mcVersion: "1.21.4" });
    expect(out.length).toBeGreaterThan(3);
    expect(calls).toHaveLength(0);
  });

  it("resolves the newest file, building a forgecdn link when the author disabled direct downloads", async () => {
    process.env.CURSEFORGE_API_KEY = "k";
    mockFetch(() => json({ data: [{ id: 5001234, displayName: "v1", fileName: "cool mod.jar", downloadUrl: null, gameVersions: ["1.21.4", "Fabric"], hashes: [{ value: "abc", algo: 1 }], releaseType: 1 }] }));
    const r = await resolveCurseForgeFile(42, "mod", "FABRIC", "1.21.4");
    expect(r.url).toBe("https://edge.forgecdn.net/files/5001/234/cool%20mod.jar");
    expect(r).toMatchObject({ sha1: "abc", exact: true });
    expect(checkDownloadUrl(r.url, [".jar"]).ok).toBe(true);
  });

  it("maps a mod to a card (mods run on both sides, plugins server-only)", () => {
    expect(mapCfMod(mod, "mod")).toMatchObject({ clientSide: "required", serverSide: "required" });
    expect(mapCfMod(mod, "plugin")).toMatchObject({ clientSide: "unsupported" });
  });
});

describe("unified browse", () => {
  const input = { projectType: "plugin", category: "popular", source: "all", query: "", software: "PAPER", mcVersion: "1.21.4" } as const;

  it("merges both sources, most downloaded first", async () => {
    mockFetch(() => json({ hits: [{ slug: "mr-top", title: "MR Top", description: "Modrinth plugin", downloads: 999_999_999, server_side: "required", client_side: "unsupported" }] }));
    const { projects, notes } = await browseAddons(input);
    expect(projects[0].slug).toBe("mr-top");
    expect(projects.some((p) => p.source === "curseforge")).toBe(true);
    expect(notes).toEqual([]);
  });

  it("shows a project once when both sources list it, keeping Modrinth", async () => {
    mockFetch(() => json({ hits: [{ slug: "worldedit", title: "WorldEdit", description: "Modrinth copy", downloads: 5000, server_side: "required", client_side: "unsupported" }] }));
    const { projects } = await browseAddons(input);
    const we = projects.filter((p) => p.title.toLowerCase() === "worldedit");
    expect(we).toHaveLength(1);
    expect(we[0].source).toBe("modrinth");
  });

  it("keeps projects whose titles have no ASCII letters apart (they must not hide each other)", async () => {
    mockFetch(() => json({ hits: [
      { slug: "ar-one", title: "إضافة أولى", description: "Arabic one", downloads: 5000, server_side: "required", client_side: "unsupported" },
      { slug: "ar-two", title: "إضافة ثانية", description: "Arabic two", downloads: 4000, server_side: "required", client_side: "unsupported" },
    ] }));
    const { projects } = await browseAddons(input);
    expect(projects.filter((p) => p.slug === "ar-one" || p.slug === "ar-two")).toHaveLength(2);
  });

  it("falls back gracefully when Modrinth is down", async () => {
    mockFetch(() => new Response("nope", { status: 503 }));
    const { projects, notes } = await browseAddons(input);
    expect(notes[0]).toMatch(/Modrinth is not reachable/);
    expect(projects.length).toBeGreaterThan(3);
    expect(projects.every((p) => p.source === "curseforge")).toBe(true);
  });

  it("source switcher limits results", async () => {
    mockFetch(() => json({ hits: [] }));
    const cf = await browseAddons({ ...input, source: "curseforge" });
    expect(calls).toHaveLength(0);
    expect(cf.projects.every((p) => p.source === "curseforge")).toBe(true);
    await browseAddons({ ...input, source: "modrinth" });
    expect(calls).toHaveLength(1);
  });

  it("a pasted Modrinth link returns that one project", async () => {
    mockFetch((url) => (url.includes("/projects?") ? json([{ slug: "luckperms", title: "LuckPerms", description: "Permissions", downloads: 10, project_type: "mod" }]) : json({ project_type: "mod" })));
    const { projects } = await browseAddons({ ...input, query: "https://modrinth.com/plugin/luckperms" });
    expect(projects).toHaveLength(1);
    expect(projects[0]).toMatchObject({ source: "modrinth", ref: "luckperms" });
  });

  it("a pasted CurseForge link resolves from the built-in catalog without a key", async () => {
    mockFetch(() => json({}));
    const { projects } = await browseAddons({ ...input, query: "https://www.curseforge.com/minecraft/bukkit-plugins/worldedit" });
    expect(projects[0]).toMatchObject({ source: "curseforge", slug: "worldedit" });
  });

  it("rejects unknown links", async () => {
    await expect(browseAddons({ ...input, query: "https://example.com/x" })).rejects.toThrow(/modrinth.com or curseforge.com/);
  });
});

describe("install mapping", () => {
  const versions = (file: object, extra = {}) => json([{ id: "v1abcdef", version_number: "1.0", game_versions: ["1.21.4"], files: [{ primary: true, hashes: {}, ...file }], ...extra }]);

  it("installs a Modrinth plugin jar into /plugins", async () => {
    mockFetch((url) => (url.includes("api.modrinth.com/v2/project/") ? versions({ url: "https://cdn.modrinth.com/data/x/versions/y/Plug.jar", filename: "Plug.jar" }) : bytes(Buffer.from("jar"))));
    const out = await installProject(server(), { source: "modrinth", projectType: "plugin", ref: "plug" });
    expect(out.file).toBe("Plug.jar");
    expect(uploads[0]).toMatchObject({ dir: "/plugins", name: "Plug.jar" });
    expect(decodeURIComponent(calls[0].url)).toContain('loaders=["paper","spigot","bukkit"]');
  });

  it("installs a mod into /mods; curated CurseForge items fetch through their Modrinth mirror without a key", async () => {
    mockFetch((url) => (url.includes("api.modrinth.com/v2/project/") ? versions({ url: "https://cdn.modrinth.com/data/x/versions/y/Lith.jar", filename: "Lith.jar" }) : bytes(Buffer.from("jar"))));
    await installProject(server({ software: "FABRIC" }), { source: "curseforge", projectType: "mod", ref: "lithium" });
    expect(calls[0].url).toContain("/project/lithium/version");
    expect(uploads[0]).toMatchObject({ dir: "/mods", name: "Lith.jar" });
  });

  it("an unknown CurseForge project without a key gives a clear message", async () => {
    await expect(installProject(server(), { source: "curseforge", projectType: "plugin", ref: "not-in-catalog" })).rejects.toThrow(/CurseForge connection/);
  });

  it("refuses downloads from hosts that are not allow-listed", async () => {
    mockFetch((url) => (url.includes("api.modrinth.com/v2/project/") ? versions({ url: "https://evil.example.com/Plug.jar", filename: "Plug.jar" }) : bytes(Buffer.from("x"))));
    await expect(installProject(server(), { source: "modrinth", projectType: "plugin", ref: "plug" })).rejects.toThrow(/not allowed/);
    expect(uploads).toHaveLength(0);
  });

  it("refuses a redirect that leaves the allow-list", async () => {
    mockFetch((url) => (url.includes("api.modrinth.com/v2/project/") ? versions({ url: "https://cdn.modrinth.com/a/Plug.jar", filename: "Plug.jar" }) : new Response(null, { status: 302, headers: { location: "http://127.0.0.1/Plug.jar" } })));
    await expect(installProject(server(), { source: "modrinth", projectType: "plugin", ref: "plug" })).rejects.toThrow(/not allowed|https/);
  });

  it("rejects a jar name with a path in it", async () => {
    mockFetch((url) => (url.includes("api.modrinth.com/v2/project/") ? versions({ url: "https://cdn.modrinth.com/a/Plug.jar", filename: "../../evil.jar" }) : bytes(Buffer.from("x"))));
    await expect(installProject(server(), { source: "modrinth", projectType: "plugin", ref: "plug" })).rejects.toThrow(/plain \.jar/);
  });

  it("installs a CurseForge server pack zip with extraction after a backup", async () => {
    process.env.CURSEFORGE_API_KEY = "k";
    mockFetch((url) => {
      if (url.includes("forgecdn.net")) return bytes(zip({ "start.sh": "run", "server.properties": "motd=x" }));
      if (url.includes("/mods/search")) return json({ data: [{ id: 7, name: "Pack", slug: "pack", summary: "A modpack", downloadCount: 100 }] });
      if (url.includes("/files/9")) return json({ data: { id: 9, displayName: "server", fileName: "Pack-server.zip", downloadUrl: "https://mediafilez.forgecdn.net/files/1/9/Pack-server.zip", gameVersions: ["1.20.1"] } });
      if (url.includes("/files")) return json({ data: [{ id: 8, displayName: "Pack", fileName: "Pack.zip", downloadUrl: "https://edge.forgecdn.net/files/1/8/Pack.zip", gameVersions: ["1.20.1"], serverPackFileId: 9 }] });
      return bytes(zip({ "start.sh": "run", "server.properties": "motd=x" }));
    });
    const out = await installProject(server({ software: "FORGE", version: "1.20.1" }), { source: "curseforge", projectType: "modpack", ref: "pack" });
    expect(out.file).toBe("Pack-server.zip");
    expect(uploads.map((u) => u.name).sort()).toEqual(["server.properties", "start.sh"]);
    expect(uploads.every((u) => !u.extract)).toBe(true);
  });

  it("installs a Modrinth .mrpack: overrides plus verified index files", async () => {
    const jar = Buffer.from("modjar");
    const mrpack = zip({
      "modrinth.index.json": JSON.stringify({ name: "P", dependencies: { minecraft: "1.21.4" }, files: [
        { path: "mods/a.jar", hashes: { sha1: sha1(jar) }, downloads: ["https://cdn.modrinth.com/data/a/a.jar"], fileSize: 6 },
        { path: "mods/client.jar", downloads: ["https://cdn.modrinth.com/data/c/c.jar"], env: { server: "unsupported" } },
      ] }),
      "overrides/config/x.toml": "a=1",
    });
    mockFetch((url) => {
      if (url.includes("api.modrinth.com/v2/project/")) return versions({ url: "https://cdn.modrinth.com/data/p/versions/1/Pack.mrpack", filename: "Pack.mrpack" });
      return bytes(url.endsWith(".mrpack") ? mrpack : jar);
    });
    await installProject(server({ software: "FABRIC" }), { source: "modrinth", projectType: "modpack", ref: "pack" });
    expect(uploads.map((u) => `${u.dir}/${u.name}`).sort()).toEqual(["/config/x.toml", "/mods/a.jar"]);
  });

  it("fails the mrpack when a file does not match its SHA-1", async () => {
    const mrpack = zip({ "modrinth.index.json": JSON.stringify({ files: [{ path: "mods/a.jar", hashes: { sha1: "0".repeat(40) }, downloads: ["https://cdn.modrinth.com/a.jar"] }] }) });
    mockFetch((url) => (url.includes("api.modrinth.com/v2/project/") ? versions({ url: "https://cdn.modrinth.com/p/Pack.mrpack", filename: "Pack.mrpack" }) : bytes(url.endsWith(".mrpack") ? mrpack : Buffer.from("other"))));
    await expect(installProject(server({ software: "FABRIC" }), { source: "modrinth", projectType: "modpack", ref: "pack" })).rejects.toThrow(/integrity/);
  });

  it("mock provisioner installs a marked placeholder, no download", async () => {
    mockFetch(() => bytes(Buffer.from("x")));
    await installProject(server({ provisioner: "MOCK" }), { source: "modrinth", projectType: "plugin", ref: "plug" });
    expect(calls).toHaveLength(0);
    expect(uploads[0].name).toBe("plug.jar");
  });
});

describe("mrpack parsing", () => {
  it("reads zips and rejects unsafe or hostless packs", () => {
    expect(readZip(zip({ "a.txt": "hi" }))[0].data().toString()).toBe("hi");
    expect(() => readZip(Buffer.from("nope"))).toThrow();
    expect(() => planMrpack(zip({ "modrinth.index.json": JSON.stringify({ files: [{ path: "../x", downloads: ["https://cdn.modrinth.com/x"] }] }) }))).toThrow(/unsafe/);
    expect(() => planMrpack(zip({ "modrinth.index.json": JSON.stringify({ files: [{ path: "mods/x.jar", downloads: ["https://evil.example.com/x"] }] }) }))).toThrow(/allowed host/);
    expect(() => planMrpack(zip({ "other.json": "{}" }))).toThrow(/modrinth.index.json/);
  });
});

describe("resource pack SHA-1 apply", () => {
  const packVersions = (sha: string | undefined, games = ["1.21.4"]) =>
    json([{ id: "v1abcdef", version_number: "2", game_versions: games, files: [{ primary: true, url: "https://cdn.modrinth.com/data/p/versions/v/Pack.zip", filename: "Pack.zip", hashes: sha ? { sha1: sha } : {} }] }]);

  it("downloads the pack for the server version, verifies SHA-1 and yields the properties", async () => {
    mockFetch((url) => (url.includes("api.modrinth.com/v2/project/") ? packVersions(sha1(ZIP)) : bytes(ZIP)));
    const pack = await resolveResourcePack(server(), { source: "modrinth", projectType: "resourcepack", ref: "faithful-32x" });
    expect(decodeURIComponent(calls[0].url)).toContain('game_versions=["1.21.4"]');
    expect(decodeURIComponent(calls[0].url)).not.toContain("loaders=");
    expect(pack).toMatchObject({ url: "https://cdn.modrinth.com/data/p/versions/v/Pack.zip", sha1: sha1(ZIP), exact: true });
    const props = packProperties({ url: pack.url, sha1: pack.sha1.toUpperCase(), required: false, prompt: "" });
    expect(props["resource-pack"]).toBe(pack.url);
    expect(props["resource-pack-sha1"]).toBe(sha1(ZIP));
  });

  it("rejects a pack whose bytes do not match the published SHA-1", async () => {
    mockFetch((url) => (url.includes("api.modrinth.com/v2/project/") ? packVersions("f".repeat(40)) : bytes(ZIP)));
    await expect(resolveResourcePack(server(), { source: "modrinth", projectType: "resourcepack", ref: "p" })).rejects.toThrow(/integrity/);
  });

  it("computes the SHA-1 itself when the API gives none, and flags a closest-version match", async () => {
    mockFetch((url) => {
      if (!url.includes("api.modrinth.com/v2/project/")) return bytes(ZIP);
      return url.includes("game_versions") ? json([]) : packVersions(undefined, ["1.20.1"]);
    });
    const pack = await resolveResourcePack(server(), { source: "modrinth", projectType: "resourcepack", ref: "p" });
    expect(pack).toMatchObject({ sha1: sha1(ZIP), exact: false });
  });

  it("curated CurseForge packs resolve through Modrinth without a key", async () => {
    mockFetch((url) => (url.includes("api.modrinth.com/v2/project/") ? packVersions(sha1(ZIP)) : bytes(ZIP)));
    await resolveResourcePack(server(), { source: "curseforge", projectType: "resourcepack", ref: "faithful-32x" });
    expect(calls[0].url).toContain("/project/faithful-32x/version");
  });

  it("refuses pack downloads that are not zips from allowed hosts", async () => {
    mockFetch((url) => (url.includes("api.modrinth.com/v2/project/") ? json([{ id: "v1abcdef", version_number: "1", game_versions: ["1.21.4"], files: [{ primary: true, url: "https://example.com/Pack.zip", filename: "Pack.zip" }] }]) : bytes(ZIP)));
    await expect(resolveResourcePack(server(), { source: "modrinth", projectType: "resourcepack", ref: "p" })).rejects.toThrow(/not allowed/);
  });
});
