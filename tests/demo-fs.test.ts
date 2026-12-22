import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  DEMO_NOW,
  MAX_EDIT_CHARS,
  MAX_FS_USER_NODES,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  baseName,
  breadcrumbs,
  cleanName,
  createFile,
  createFolder,
  deleteNodes,
  fsTotals,
  getNode,
  initialFs,
  isEditableName,
  joinPath,
  listDir,
  parentOf,
  renameNode,
  reservedJarNames,
  saveFile,
  unmanagedJarKeys,
  uploadFile,
  withPluginJars,
  type DemoFs,
  type FsResult,
} from "@/lib/demo-fs";
import { addDemoFile, createMockFile, resetDemoFiles, toggleDemoFile } from "@/lib/demo-files";

const ok = (r: FsResult): DemoFs => {
  expect(r.ok, JSON.stringify(r.ok ? "" : r.error)).toBe(true);
  return r.fs;
};
const names = (fs: DemoFs, dir: string) => listDir(fs, dir).map((n) => baseName(n.path));

describe("demo fs: fixture and navigation", () => {
  it("looks like a Paper server folder", () => {
    const fs = initialFs();
    expect(names(fs, "/")).toEqual(["backups", "config", "logs", "plugins", "world", "bukkit.yml", "eula.txt", "ops.json", "server.jar", "server.properties", "spigot.yml", "whitelist.json"]);
    expect(names(fs, "/config")).toEqual(["paper-global.yml"]);
    expect(names(fs, "/plugins")).toEqual(["LuckPerms"]);
    expect(names(fs, "/plugins/LuckPerms")).toEqual(["config.yml"]);
    expect(names(fs, "/world")).toEqual(["region", "level.dat"]);
    expect(names(fs, "/logs")).toEqual(["latest.log"]);
    expect(fsTotals(fs).files).toBeGreaterThan(12);
  });
  it("lists folders before files, each sorted, and only direct children", () => {
    const list = listDir(initialFs(), "/");
    const firstFile = list.findIndex((n) => n.kind === "file");
    expect(list.slice(0, firstFile).every((n) => n.kind === "dir")).toBe(true);
    expect(list.slice(firstFile).every((n) => n.kind === "file")).toBe(true);
    expect(list.every((n) => parentOf(n.path) === "/")).toBe(true);
    expect(listDir(initialFs(), "/missing")).toEqual([]);
  });
  it("path helpers and breadcrumbs", () => {
    expect(parentOf("/a/b/c")).toBe("/a/b");
    expect(parentOf("/a")).toBe("/");
    expect(parentOf("/")).toBe("/");
    expect(joinPath("/", "x")).toBe("/x");
    expect(joinPath("/a", "x")).toBe("/a/x");
    expect(baseName("/a/b.txt")).toBe("b.txt");
    expect(breadcrumbs("/")).toEqual([]);
    expect(breadcrumbs("/plugins/LuckPerms")).toEqual([{ name: "plugins", path: "/plugins" }, { name: "LuckPerms", path: "/plugins/LuckPerms" }]);
  });
  it("text extension rules match the real file manager", () => {
    for (const n of ["a.yml", "a.YAML", "a.json", "server.properties", "a.txt", "a.toml", "a.cfg", "a.conf", "latest.log", "a.sk", "a.ini", "pack.mcmeta", "README.md"]) expect(isEditableName(n), n).toBe(true);
    for (const n of ["a.jar", "level.dat", "r.0.0.mca", "a.zip", "a.png", "yml", "a.yml.bak"]) expect(isEditableName(n), n).toBe(false);
  });
  it("is deterministic: same fixture every call, no clock or random source", () => {
    expect(initialFs()).toEqual(initialFs());
    const src = readFileSync(path.resolve(__dirname, "../src/lib/demo-fs.ts"), "utf8");
    expect(src).not.toMatch(/Date\.now|new Date\(|Math\.random|fetch\(|localStorage|sessionStorage|indexedDB|document\.cookie/);
  });
  it("fixture sizes match their text", () => {
    for (const n of initialFs()) if (n.content !== undefined) expect(n.size).toBe(new TextEncoder().encode(n.content).length);
  });
});

describe("demo fs: names and path traversal", () => {
  it("cleanName strips separators, dots, control characters and long names", () => {
    expect(cleanName("../../etc/passwd")).toBe("passwd");
    expect(cleanName("..\\..\\win.ini")).toBe("win.ini");
    expect(cleanName("a/b")).toBe("b");
    expect(cleanName("nul\u0000.txt")).toBe("nul.txt");
    expect(cleanName("..")).toBeNull();
    expect(cleanName("/")).toBeNull();
    expect(cleanName("   ")).toBeNull();
    expect(cleanName("")).toBeNull();
    expect(cleanName("x".repeat(500))!.length).toBeLessThanOrEqual(48);
    expect(cleanName("<script>alert(1)</script>.txt")).not.toMatch(/[<>]/);
  });
  it("new folders and files can never escape the tree", () => {
    const fs = initialFs();
    for (const raw of ["../evil", "..\\evil", "/etc/evil", "a/../../evil"]) {
      const r = createFolder(fs, "/config", raw);
      expect(r.ok, raw).toBe(true);
      if (r.ok) expect(parentOf(r.path), raw).toBe("/config");
    }
    for (const bad of ["", "..", ".", "/", "\\", "  ", "\u0000"]) expect(createFolder(fs, "/", bad), JSON.stringify(bad)).toMatchObject({ ok: false, error: "invalidName" });
  });
  it("rejects duplicates case-insensitively and unknown parents", () => {
    const fs = initialFs();
    expect(createFolder(fs, "/", "CONFIG")).toMatchObject({ ok: false, error: "exists" });
    expect(createFile(fs, "/", "EULA.TXT")).toMatchObject({ ok: false, error: "exists" });
    expect(createFolder(fs, "/nope", "x")).toMatchObject({ ok: false, error: "notFound" });
    expect(createFile(fs, "/nope", "x.yml")).toMatchObject({ ok: false, error: "notFound" });
  });
  it("only text files can be created", () => {
    expect(createFile(initialFs(), "/", "x.jar")).toMatchObject({ ok: false, error: "notEditable" });
    const fs = ok(createFile(initialFs(), "/config", "my.yml"));
    expect(getNode(fs, "/config/my.yml")).toMatchObject({ kind: "file", size: 0, content: "", modified: DEMO_NOW });
  });
});

describe("demo fs: create, rename, delete", () => {
  it("creates a folder that shows up first and is empty", () => {
    const fs = ok(createFolder(initialFs(), "/", "mods"));
    expect(names(fs, "/")[0]).toBe("backups");
    expect(names(fs, "/")).toContain("mods");
    expect(names(fs, "/mods")).toEqual([]);
  });
  it("renames a file in place and a folder with all its children", () => {
    let fs = ok(renameNode(initialFs(), "/eula.txt", "EULA-old.txt"));
    expect(getNode(fs, "/eula.txt")).toBeUndefined();
    expect(getNode(fs, "/EULA-old.txt")?.content).toContain("eula=true");
    fs = ok(renameNode(fs, "/world", "world-old"));
    expect(names(fs, "/")).toContain("world-old");
    expect(getNode(fs, "/world-old/region/r.0.0.mca")).toBeDefined();
    expect(fs.some((n) => n.path.startsWith("/world/"))).toBe(false);
    // a sibling that merely starts with the same letters is untouched
    fs = ok(createFolder(fs, "/", "world-extra"));
    fs = ok(renameNode(fs, "/world-old", "w"));
    expect(getNode(fs, "/world-extra")).toBeDefined();
  });
  it("rename refuses duplicates, bad names and missing paths; renaming to the same name is a no-op", () => {
    const fs = initialFs();
    expect(renameNode(fs, "/eula.txt", "ops.json")).toMatchObject({ ok: false, error: "exists" });
    expect(renameNode(fs, "/eula.txt", "..")).toMatchObject({ ok: false, error: "invalidName" });
    expect(renameNode(fs, "/missing", "x")).toMatchObject({ ok: false, error: "notFound" });
    expect(renameNode(fs, "/eula.txt", "../../eula.txt")).toMatchObject({ ok: true, path: "/eula.txt" });
    expect(renameNode(fs, "/eula.txt", "eula.txt")).toMatchObject({ ok: true, fs });
    const moved = renameNode(fs, "/eula.txt", "../sub/x.txt");
    expect(moved).toMatchObject({ ok: true, path: "/x.txt" });
  });
  it("delete removes the folder and everything below, and nothing else", () => {
    const fs = deleteNodes(initialFs(), ["/world", "/eula.txt"]);
    expect(names(fs, "/")).not.toContain("world");
    expect(fs.some((n) => n.path.startsWith("/world"))).toBe(false);
    expect(names(fs, "/")).not.toContain("eula.txt");
    expect(names(fs, "/")).toContain("config");
    expect(deleteNodes(initialFs(), ["/nope"])).toEqual(initialFs());
  });
  it("never mutates its input", () => {
    const before = initialFs();
    const snapshot = JSON.stringify(before);
    createFolder(before, "/", "a");
    renameNode(before, "/eula.txt", "b.txt");
    deleteNodes(before, ["/world"]);
    saveFile(before, "/eula.txt", "changed");
    uploadFile(before, "/", { name: "u.txt", size: 3, text: "abc" });
    expect(JSON.stringify(before)).toBe(snapshot);
  });
});

describe("demo fs: editing in memory", () => {
  it("saves text, updates the size and the modified label", () => {
    const fs = ok(saveFile(initialFs(), "/server.properties", "motd=Hello\n"));
    const n = getNode(fs, "/server.properties")!;
    expect(n.content).toBe("motd=Hello\n");
    expect(n.size).toBe(11);
    expect(n.modified).toBe(DEMO_NOW);
  });
  it("counts bytes, not characters", () => {
    expect(getNode(ok(saveFile(initialFs(), "/eula.txt", "é")), "/eula.txt")!.size).toBe(2);
  });
  it("refuses binary, missing, folder and oversized saves", () => {
    const fs = initialFs();
    expect(saveFile(fs, "/world/level.dat", "x")).toMatchObject({ ok: false, error: "notEditable" });
    expect(saveFile(fs, "/nope.txt", "x")).toMatchObject({ ok: false, error: "notFound" });
    expect(saveFile(fs, "/config", "x")).toMatchObject({ ok: false, error: "notFound" });
    expect(saveFile(fs, "/eula.txt", "x".repeat(MAX_EDIT_CHARS + 1))).toMatchObject({ ok: false, error: "tooLarge" });
    expect(saveFile(fs, "/eula.txt", "x".repeat(MAX_EDIT_CHARS))).toMatchObject({ ok: true });
  });
  it("caps the total text kept in memory", () => {
    let fs = initialFs();
    const big = "x".repeat(MAX_EDIT_CHARS);
    const targets = ["/eula.txt", "/ops.json", "/whitelist.json", "/bukkit.yml", "/spigot.yml"];
    let refused = false;
    for (const t of targets) {
      const r = saveFile(fs, t, big);
      if (r.ok) fs = r.fs;
      else refused = r.error === "tooLarge";
    }
    expect(refused).toBe(true);
  });
});

describe("demo fs: uploads", () => {
  it("adds a temporary file into the current folder with a sanitised name", () => {
    const fs = ok(uploadFile(initialFs(), "/plugins", { name: "../../My Plugin?.jar", size: 2048 }));
    const n = fs.find((x) => x.temp)!;
    expect(parentOf(n.path)).toBe("/plugins");
    expect(baseName(n.path)).not.toMatch(/[?/\\]/);
    expect(n.size).toBe(2048);
    expect(n.content).toBeUndefined();
  });
  it("keeps the text of a small editable upload for the viewer and drops it for anything else", () => {
    let fs = ok(uploadFile(initialFs(), "/", { name: "notes.txt", size: 5, text: "hello" }));
    expect(getNode(fs, "/notes.txt")?.content).toBe("hello");
    fs = ok(uploadFile(fs, "/", { name: "x.jar", size: 5, text: "hello" }));
    expect(getNode(fs, "/x.jar")?.content).toBeUndefined();
    fs = ok(uploadFile(fs, "/", { name: "big.txt", size: 300 * 1024, text: "y" }));
    expect(getNode(fs, "/big.txt")?.content).toBeUndefined();
  });
  it("renames duplicates: a.jar, a (2).jar, a (3).jar", () => {
    let fs = initialFs();
    for (let i = 0; i < 3; i++) fs = ok(uploadFile(fs, "/", { name: "a.jar", size: 10 }));
    expect(names(fs, "/").filter((n) => n.startsWith("a"))).toEqual(["a (2).jar", "a (3).jar", "a.jar"]);
  });
  it("enforces the old demo caps: empty, over 10 MiB and more than 8 temporary files", () => {
    const fs = initialFs();
    expect(uploadFile(fs, "/", { name: "e.jar", size: 0 })).toMatchObject({ ok: false, error: "empty" });
    expect(uploadFile(fs, "/", { name: "h.jar", size: MAX_UPLOAD_BYTES + 1 })).toMatchObject({ ok: false, error: "tooLarge" });
    expect(uploadFile(fs, "/", { name: "h.jar", size: MAX_UPLOAD_BYTES })).toMatchObject({ ok: true });
    expect(uploadFile(fs, "/nope", { name: "h.jar", size: 1 })).toMatchObject({ ok: false, error: "notFound" });
    let full = fs;
    for (let i = 0; i < MAX_UPLOAD_FILES; i++) full = ok(uploadFile(full, "/", { name: `f${i}.jar`, size: 1 }));
    expect(uploadFile(full, "/", { name: "one-more.jar", size: 1 })).toMatchObject({ ok: false, error: "tooManyTemp" });
    // deleting one frees a slot again
    expect(uploadFile(deleteNodes(full, ["/f0.jar"]), "/", { name: "one-more.jar", size: 1 })).toMatchObject({ ok: true });
  });
  it("caps what a visitor can create", () => {
    let fs = initialFs();
    for (let i = 0; i < MAX_FS_USER_NODES; i++) fs = ok(createFolder(fs, "/", `d${i}`));
    expect(createFolder(fs, "/", "overflow")).toMatchObject({ ok: false, error: "tooMany" });
    expect(uploadFile(fs, "/", { name: "x.jar", size: 1 })).toMatchObject({ ok: false, error: "tooMany" });
  });
  it("size accounting: totals follow every change", () => {
    const base = fsTotals(initialFs());
    const up = fsTotals(ok(uploadFile(initialFs(), "/", { name: "a.jar", size: 1000 })));
    expect(up.bytes).toBe(base.bytes + 1000);
    expect(up.files).toBe(base.files + 1);
    expect(fsTotals(ok(createFolder(initialFs(), "/", "d"))).folders).toBe(base.folders + 1);
  });
});

describe("demo fs: plugin jars from the Plugins tab", () => {
  it("shows the toggled jars in /plugins as managed nodes and follows .jar <-> .jar.disabled", () => {
    const jars = resetDemoFiles();
    let view = withPluginJars(initialFs(), jars);
    expect(names(view, "/plugins")).toEqual(["LuckPerms", "EssentialsX-2.20.jar", "Geyser-Spigot.jar.disabled", "LuckPerms-5.4.jar", "WorldEdit-7.3.jar"]);
    expect(getNode(view, "/plugins/LuckPerms-5.4.jar")?.managed).toBe(true);
    view = withPluginJars(initialFs(), toggleDemoFile(jars, "base-luckperms"));
    expect(names(view, "/plugins")).toContain("LuckPerms-5.4.jar.disabled");
    expect(names(view, "/plugins")).not.toContain("LuckPerms-5.4.jar");
  });
  it("managed jars cannot be renamed, deleted or edited here, and the mirror is not stored", () => {
    const view = withPluginJars(initialFs(), resetDemoFiles());
    expect(renameNode(view, "/plugins/LuckPerms-5.4.jar", "x.jar")).toMatchObject({ ok: false, error: "managed" });
    expect(deleteNodes(view, ["/plugins/LuckPerms-5.4.jar"]).some((n) => n.path === "/plugins/LuckPerms-5.4.jar")).toBe(true);
    expect(withPluginJars(view, resetDemoFiles())).toEqual(view);
    expect(withPluginJars(view, [])).toEqual(initialFs());
  });
  it("a mirrored jar's name is reserved: create, rename and upload cannot shadow it (enabled or disabled spelling)", () => {
    const jars = resetDemoFiles();
    const reserved = reservedJarNames(jars);
    const fs = initialFs();
    for (const n of ["LuckPerms-5.4.jar", "luckperms-5.4.JAR", "LuckPerms-5.4.jar.disabled", "Geyser-Spigot.jar"]) {
      expect(createFolder(fs, "/plugins", n, reserved), n).toMatchObject({ ok: false, error: "exists" });
    }
    const lp = ok(createFolder(fs, "/plugins", "tmp", reserved));
    expect(renameNode(lp, "/plugins/tmp", "WorldEdit-7.3.jar", reserved)).toMatchObject({ ok: false, error: "exists" });
    expect(renameNode(lp, "/plugins/tmp", "WorldEdit-7.3.jar.disabled", reserved)).toMatchObject({ ok: false, error: "exists" });
    const up = ok(uploadFile(fs, "/plugins", { name: "LuckPerms-5.4.jar", size: 9 }, reserved));
    expect(up.some((n) => n.path === "/plugins/LuckPerms-5.4 (2).jar")).toBe(true);
    // only /plugins is affected
    expect(createFolder(fs, "/config", "LuckPerms-5.4.jar", reserved).ok).toBe(true);
    // the Files and Plugins views agree: every jar has exactly one row
    const view = withPluginJars(up, jars);
    for (const j of jars) expect(view.filter((n) => n.path.toLowerCase() === `/plugins/${j.name.toLowerCase()}`)).toHaveLength(1);
  });
  it("shadowing in the other order: a file made in the file manager reserves its name for the Plugins tab", () => {
    const fs = ok(uploadFile(initialFs(), "/plugins", { name: "MyPlugin-1.0.jar", size: 5 }));
    const taken = unmanagedJarKeys(fs);
    expect(taken.has("myplugin-1.0.jar")).toBe(true);
    // the mock name is skipped, a catalogue install of the same name is auto-renamed
    const mock = createMockFile(resetDemoFiles(), undefined, taken);
    expect(mock.ok && mock.added.name).toBe("MyPlugin-1.1.jar");
    const inst = addDemoFile(resetDemoFiles(), { name: "myplugin-1.0.jar.disabled", size: 9 }, undefined, taken);
    expect(inst.ok && inst.added.name).toBe("myplugin-1.0 (2).jar.disabled");
    expect(addDemoFile(resetDemoFiles(), { name: "Other.jar", size: 9 }, undefined, taken).ok).toBe(true);
    // withPluginJars never drops a managed row, even if a colliding stored file somehow exists
    const jars = [...resetDemoFiles(), { id: "t1", name: "MyPlugin-1.0.jar", size: 3, temp: true }];
    const view = withPluginJars(fs, jars);
    expect(view.filter((n) => n.path === "/plugins/MyPlugin-1.0.jar" && n.managed)).toHaveLength(1);
    expect(view.filter((n) => n.path.toLowerCase() === "/plugins/myplugin-1.0.jar")).toHaveLength(1);
    expect(getNode(fs, "/plugins/MyPlugin-1.0.jar")?.managed).toBeUndefined(); // still stored; only hidden while the names collide
  });
  it("a FOLDER named like a jar reserves the name too", () => {
    const fs = ok(createFolder(initialFs(), "/plugins", "Foo.jar"));
    const taken = unmanagedJarKeys(fs);
    expect(taken.has("foo.jar")).toBe(true);
    const inst = addDemoFile(resetDemoFiles(), { name: "foo.jar.disabled", size: 9 }, undefined, taken);
    expect(inst.ok && inst.added.name).toBe("foo (2).jar.disabled");
    const fs2 = ok(createFolder(initialFs(), "/plugins", "MyPlugin-1.0.jar"));
    const mock = createMockFile(resetDemoFiles(), undefined, unmanagedJarKeys(fs2));
    expect(mock.ok && mock.added.name).toBe("MyPlugin-1.1.jar");
    // even if a managed jar of that name exists, the view never has two rows for one path
    const view = withPluginJars(fs2, [...resetDemoFiles(), { id: "t1", name: "MyPlugin-1.0.jar", size: 3, temp: true }]);
    const paths = view.map((n) => n.path);
    expect(new Set(paths).size).toBe(paths.length);
  });
  it("/plugins cannot be renamed or deleted (it holds the mirrored jars)", () => {
    const fs = initialFs();
    expect(getNode(fs, "/plugins")?.locked).toBe(true);
    expect(renameNode(fs, "/plugins", "x")).toMatchObject({ ok: false, error: "protected" });
    expect(deleteNodes(fs, ["/plugins", "/world"]).some((n) => n.path === "/plugins/LuckPerms/config.yml")).toBe(true);
    expect(getNode(deleteNodes(fs, ["/plugins"]), "/plugins")).toBeDefined();
    expect(getNode(deleteNodes(fs, ["/plugins", "/world"]), "/world")).toBeUndefined();
    expect(renameNode(fs, "/plugins/LuckPerms", "LP")).toMatchObject({ ok: true });
  });
  it("delete only removes what exists: the removed count is derived from the tree", () => {
    const before = initialFs();
    const after = deleteNodes(before, ["/world", "/nope"]);
    expect(before.length - after.length).toBe(before.filter((n) => n.path === "/world" || n.path.startsWith("/world/")).length);
  });
});

describe("demo fs: reset restores the fixture exactly", () => {
  it("initialFs after any amount of changes is identical to a fresh one", () => {
    let fs = ok(createFolder(initialFs(), "/", "x"));
    fs = ok(saveFile(fs, "/eula.txt", "changed"));
    fs = deleteNodes(fs, ["/world"]);
    expect(fs).not.toEqual(initialFs());
    expect(initialFs()).toEqual(initialFs());
    expect(getNode(initialFs(), "/eula.txt")?.content).toContain("eula=true");
  });
});
