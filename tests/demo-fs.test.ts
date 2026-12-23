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
  folderList,
  listDir,
  moveNodes,
  parentOf,
  renameNode,
  reservedJarNames,
  saveFile,
  unmanagedJarKeys,
  uploadFile,
  withPluginJars,
  type DemoFs,
  type MoveSkipReason,
  type FsResult,
} from "@/lib/demo-fs";
import { DICT } from "@/lib/i18n-dict";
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

describe("moveNodes", () => {
  const paths = (fs: DemoFs) => fs.map((n) => n.path).sort();
  const jars = [{ name: "Vault.jar", size: 1000, enabled: true, temp: false }] as never;
  const reserved = reservedJarNames(jars);

  it("moves a file into an existing folder and keeps its node data", () => {
    const base = initialFs();
    const r = moveNodes(base, ["/ops.json"], "/config");
    expect(r.moved).toEqual(["/config/ops.json"]);
    expect(r.skipped).toEqual([]);
    expect(getNode(r.fs, "/ops.json")).toBeUndefined();
    expect(getNode(r.fs, "/config/ops.json")?.content).toBe(getNode(base, "/ops.json")?.content);
    expect(base).toEqual(initialFs());
  });
  it("moves a folder with every descendant and rewrites their paths", () => {
    const r = moveNodes(initialFs(), ["/world"], "/backups");
    expect(r.moved).toEqual(["/backups/world"]);
    expect(getNode(r.fs, "/backups/world/region/r.0.0.mca")).toBeDefined();
    expect(r.fs.some((n) => n.path === "/world" || n.path.startsWith("/world/"))).toBe(false);
    expect(listDir(r.fs, "/backups/world/region").map((n) => baseName(n.path))).toEqual(["r.-1.0.mca", "r.0.0.mca"]);
  });
  it("keeps the node count and the totals", () => {
    const base = initialFs();
    const r = moveNodes(base, ["/world", "/ops.json"], "/backups");
    expect(r.fs).toHaveLength(base.length);
    expect(fsTotals(r.fs)).toEqual(fsTotals(base));
  });
  it("moving to the root works, and the current parent is a no-op ('same')", () => {
    const up = moveNodes(initialFs(), ["/config/paper-global.yml"], "/");
    expect(up.moved).toEqual(["/paper-global.yml"]);
    const same = moveNodes(initialFs(), ["/ops.json"], "/");
    expect(same.moved).toEqual([]);
    expect(same.skipped).toEqual([{ path: "/ops.json", reason: "same" }]);
    expect(same.fs).toHaveLength(initialFs().length);
  });
  it("refuses a folder moved into itself or its own descendant", () => {
    const base = initialFs();
    expect(moveNodes(base, ["/world"], "/world").skipped).toEqual([{ path: "/world", reason: "self" }]);
    expect(moveNodes(base, ["/world"], "/world/region").skipped).toEqual([{ path: "/world", reason: "self" }]);
    expect(moveNodes(base, ["/world"], "/world/region").fs).toBe(base);
  });
  it("refuses locked folders and managed jars", () => {
    const base = withPluginJars(initialFs(), jars);
    expect(moveNodes(base, ["/plugins"], "/config").skipped).toEqual([{ path: "/plugins", reason: "protected" }]);
    const jar = moveNodes(base, ["/plugins/Vault.jar"], "/config");
    expect(jar.moved).toEqual([]);
    expect(jar.skipped).toEqual([{ path: "/plugins/Vault.jar", reason: "managed" }]);
    expect(jar.fs).toBe(base);
  });
  it("refuses a name that exists in the destination, case-insensitively, without overwriting", () => {
    let fs = initialFs();
    const made = createFile(fs, "/config", "OPS.JSON");
    if (!made.ok) throw new Error("setup");
    fs = made.fs;
    const r = moveNodes(fs, ["/ops.json"], "/config");
    expect(r.skipped).toEqual([{ path: "/ops.json", reason: "exists" }]);
    expect(r.fs).toBe(fs);
    expect(getNode(r.fs, "/ops.json")).toBeDefined();
  });
  it("respects the jar names the Plugins tab owns when moving into /plugins", () => {
    let fs = initialFs();
    for (const name of ["vault.JAR.disabled", "Other.jar"]) {
      const up = uploadFile(fs, "/config", { name, size: 10 });
      if (!up.ok) throw new Error("setup");
      fs = up.fs;
    }
    const res = moveNodes(fs, ["/config/vault.JAR.disabled", "/config/Other.jar"], "/plugins", { reserved });
    expect(res.skipped).toEqual([{ path: "/config/vault.JAR.disabled", reason: "reserved" }]);
    expect(res.moved).toEqual(["/plugins/Other.jar"]);
    expect(unmanagedJarKeys(res.fs).has("other.jar")).toBe(true);
    // without the reserved set the same move is allowed (the model only knows what it is told)
    expect(moveNodes(fs, ["/config/vault.JAR.disabled"], "/plugins").moved).toEqual(["/plugins/vault.JAR.disabled"]);
  });
  it("a mixed selection reports partial results with a reason per skipped item, in sorted order", () => {
    const base = initialFs();
    const r = moveNodes(base, ["/server.jar", "/plugins", "/ops.json", "/config"], "/config");
    expect(r.moved).toEqual(["/config/ops.json", "/config/server.jar"]);
    expect(r.skipped).toEqual([{ path: "/config", reason: "self" }, { path: "/plugins", reason: "protected" }]);
  });
  it("an item inside another selected item travels with it", () => {
    const r = moveNodes(initialFs(), ["/world/region", "/world", "/world/level.dat"], "/backups");
    expect(r.moved).toEqual(["/backups/world"]);
    expect(r.skipped).toEqual([]);
    expect(getNode(r.fs, "/backups/world/level.dat")).toBeDefined();
  });
  it("the destination must exist and be a folder", () => {
    const base = initialFs();
    for (const dest of ["/nope", "/ops.json", "/world/missing", ""]) {
      const r = moveNodes(base, ["/ops.json", "/eula.txt"], dest);
      expect(r.moved, dest).toEqual([]);
      expect(r.skipped.map((x) => x.reason), dest).toEqual(["notFound", "notFound"]);
      expect(r.fs).toBe(base);
    }
  });
  it("unknown paths and traversal strings are skipped, never followed", () => {
    const base = initialFs();
    const r = moveNodes(base, ["/missing.txt", "/../etc/passwd", "../ops.json", "/config/../ops.json", "//ops.json", "/", ""], "/config");
    expect(r.moved).toEqual([]);
    expect(r.skipped.every((x) => x.reason === "notFound")).toBe(true);
    expect(moveNodes(base, ["/ops.json"], "/config/../world").moved).toEqual([]);
    expect(moveNodes(base, ["/ops.json"], "/config/..").moved).toEqual([]);
    expect(paths(r.fs)).toEqual(paths(base));
  });
  it("is deterministic and Reset equals the fixture", () => {
    const a = moveNodes(initialFs(), ["/world", "/ops.json", "/server.jar"], "/backups");
    const b = moveNodes(initialFs(), ["/server.jar", "/ops.json", "/world"], "/backups");
    expect(a).toEqual(b);
    expect(initialFs()).toEqual(initialFs());
    expect(a.fs).not.toEqual(initialFs());
  });
  const withSiblings = (): DemoFs => {
    let fs = initialFs();
    for (const [d, n] of [["/", "world2"], ["/", "Config2"]] as const) {
      const r = createFolder(fs, d, n);
      if (!r.ok) throw new Error("setup");
      fs = r.fs;
    }
    return fs;
  };
  it("a shared name prefix is not ancestry: /world2 and /world move into each other", () => {
    const fs = withSiblings();
    const a = moveNodes(fs, ["/world2"], "/world");
    expect(a.moved).toEqual(["/world/world2"]);
    expect(a.skipped).toEqual([]);
    const b = moveNodes(fs, ["/world"], "/world2");
    expect(b.moved).toEqual(["/world2/world"]);
    expect(b.skipped).toEqual([]);
    const both = moveNodes(fs, ["/world2", "/world/level.dat"], "/backups");
    expect(both.moved).toEqual(["/backups/level.dat", "/backups/world2"]);
    expect(both.skipped).toEqual([]);
  });
  it("duplicate input paths move once", () => {
    const r = moveNodes(initialFs(), ["/ops.json", "/ops.json"], "/config");
    expect(r.moved).toEqual(["/config/ops.json"]);
    expect(r.skipped).toEqual([]);
  });
  it("a folder cannot move into a case-variant clash", () => {
    let fs = initialFs();
    const r0 = createFolder(fs, "/world", "Config");
    if (!r0.ok) throw new Error("setup");
    fs = r0.fs;
    const r = moveNodes(fs, ["/config"], "/world");
    expect(r.skipped).toEqual([{ path: "/config", reason: "exists" }]);
    expect(r.fs).toBe(fs);
  });
  it("is idempotent: repeating a finished move moves nothing and returns the same tree", () => {
    const first = moveNodes(initialFs(), ["/world", "/ops.json"], "/backups");
    const again = moveNodes(first.fs, first.moved, "/backups");
    expect(again.moved).toEqual([]);
    expect(again.skipped.every((x) => x.reason === "same")).toBe(true);
    expect(again.fs).toBe(first.fs);
  });
  it("keeps the tree consistent in every scenario: same count, unique names per folder, parents exist, data kept", () => {
    const reservedSet = reservedJarNames([{ name: "Vault.jar", size: 1, enabled: true, temp: false }] as never);
    const scenarios: [string[], string][] = [
      [["/world", "/ops.json"], "/backups"],
      [["/world/region", "/config", "/logs"], "/plugins/LuckPerms"],
      [["/server.jar", "/plugins", "/config"], "/config"],
      [["/config/paper-global.yml", "/eula.txt", "/world/level.dat"], "/"],
      [["/backups", "/logs"], "/plugins"],
      [["/ops.json", "/whitelist.json"], "/plugins"],
    ];
    for (const [sel, dest] of scenarios) {
      let base = initialFs();
      const dup = createFolder(base, "/config", "OPS.json");
      if (dup.ok) base = dup.fs;
      const r = moveNodes(base, sel, dest, { reserved: reservedSet });
      expect(r.fs, JSON.stringify([sel, dest])).toHaveLength(base.length);
      const seen = new Set<string>();
      for (const n of r.fs) {
        const key = n.path.toLowerCase();
        expect(seen.has(key), `duplicate ${n.path}`).toBe(false);
        seen.add(key);
        expect(n.path.startsWith("/") && !n.path.includes("//") && !n.path.endsWith("/")).toBe(true);
        const parent = parentOf(n.path);
        expect(parent === "/" || getNode(r.fs, parent)?.kind === "dir", `parent of ${n.path}`).toBe(true);
      }
      const sig = (fs: DemoFs) => fs.map((n) => `${baseName(n.path)}|${n.kind}|${n.size}|${n.content ?? ""}`).sort();
      expect(sig(r.fs)).toEqual(sig(base));
    }
  });
  it("every skip reason has English and Arabic copy", () => {
    const reasons: MoveSkipReason[] = ["notFound", "managed", "protected", "same", "self", "exists", "reserved"];
    for (const r of reasons) {
      expect(DICT[`demo.fm.move.reason.${r}`]?.en, r).toBeTruthy();
      expect(/[\u0600-\u06FF]/.test(DICT[`demo.fm.move.reason.${r}`]?.ar ?? ""), r).toBe(true);
    }
    expect(readFileSync(path.resolve(__dirname, "../src/lib/demo-fs.ts"), "utf8")).toContain('export type MoveSkipReason = "notFound" | "managed" | "protected" | "same" | "self" | "exists" | "reserved"');
  });
  it("folderList is a depth-first folder tree starting at the root", () => {
    const l = folderList(initialFs());
    expect(l[0]).toEqual({ path: "/", depth: 0 });
    expect(l.map((f) => f.path)).toEqual(["/", "/backups", "/config", "/logs", "/plugins", "/plugins/LuckPerms", "/world", "/world/region"]);
    expect(l.find((f) => f.path === "/plugins/LuckPerms")?.depth).toBe(2);
  });
});
