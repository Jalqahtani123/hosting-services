import { describe, expect, it } from "vitest";
import { translate } from "@/lib/i18n-dict";
import {
  DEFAULT_LIMITS,
  MAX_DEMO_FILES,
  MAX_DEMO_FILE_BYTES,
  MAX_DEMO_NAME_LENGTH,
  MAX_DEMO_TEMP_FILES,
  addDemoFile,
  createMockFile,
  enabledCount,
  hasAddonFile,
  removeDemoFile,
  resetDemoFiles,
  sanitizeFileName,
  splitDisabledName,
  toggleDemoFile,
  type DemoFile,
} from "@/lib/demo-files";

const SAFE = /^[A-Za-z0-9._()+ -]+$/;

describe("demo files: initial list and toggling", () => {
  it("starts with three enabled jars and one disabled jar", () => {
    const f = resetDemoFiles();
    expect(f.map((x) => x.name)).toEqual(["LuckPerms-5.4.jar", "WorldEdit-7.3.jar", "EssentialsX-2.20.jar", "Geyser-Spigot.jar.disabled"]);
    expect(f.every((x) => !x.temp)).toBe(true);
    const { enabled, total } = enabledCount(f);
    expect(translate("en", "demo.files.summary", { on: enabled, total })).toBe("3 of 4 enabled. Changes apply on restart.");
  });
  it("toggle renames .jar <-> .jar.disabled in both directions and the summary follows", () => {
    let f = resetDemoFiles();
    f = toggleDemoFile(f, "base-geyser");
    expect(f[3].name).toBe("Geyser-Spigot.jar");
    expect(enabledCount(f)).toEqual({ enabled: 4, total: 4 });
    f = toggleDemoFile(f, "base-luckperms");
    expect(f[0].name).toBe("LuckPerms-5.4.jar.disabled");
    f = toggleDemoFile(toggleDemoFile(f, "base-worldedit"), "base-essentialsx");
    expect(enabledCount(f)).toEqual({ enabled: 1, total: 4 });
    expect(toggleDemoFile(f, "base-luckperms")[0].name).toBe("LuckPerms-5.4.jar");
  });
  it("toggle does not mutate its input, ignores unknown ids and non-jar files", () => {
    const f = resetDemoFiles();
    const before = JSON.stringify(f);
    toggleDemoFile(f, "base-geyser");
    expect(JSON.stringify(f)).toBe(before);
    expect(toggleDemoFile(f, "nope")).toEqual(f);
    const withTxt = addDemoFile(f, { name: "notes.txt", size: 10 });
    expect(withTxt.ok && toggleDemoFile(withTxt.files, "tmp-1").at(-1)?.name).toBe("notes.txt");
    expect(withTxt.ok && enabledCount(withTxt.files).total).toBe(4); // a txt file is not a toggleable jar
  });
});

describe("sanitizeFileName", () => {
  it("strips path traversal and separators", () => {
    expect(sanitizeFileName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFileName("C:\\Users\\me\\evil.jar")).toBe("evil.jar");
    expect(sanitizeFileName("a/b/")).toBe("b");
    expect(sanitizeFileName("..\\..\\")).toBe("unnamed-file");
  });
  it("removes control characters and collapses whitespace", () => {
    expect(sanitizeFileName("my\u0000pl\u0007ugin\n\t  v2.jar")).toBe("myplugin v2.jar");
    expect(sanitizeFileName("a \u202e gnp.jar")).toBe("a gnp.jar");
  });
  it("drops leading dots and never returns an empty name", () => {
    expect(sanitizeFileName("...hidden.jar")).toBe("hidden.jar");
    for (const raw of ["", "   ", ".", "..", "///", "\u0000\u0001"]) expect(sanitizeFileName(raw)).toBe("unnamed-file");
    expect(sanitizeFileName(undefined as unknown as string)).toBe("unnamed-file");
  });
  it("limits length and keeps the extension", () => {
    const n = sanitizeFileName(`${"x".repeat(200)}.jar`);
    expect(n.length).toBe(MAX_DEMO_NAME_LENGTH);
    expect(n.endsWith(".jar")).toBe(true);
    const d = sanitizeFileName(`${"y".repeat(200)}.jar.disabled`);
    expect(d.length).toBeLessThanOrEqual(MAX_DEMO_NAME_LENGTH);
    expect(d.endsWith(".jar.disabled")).toBe(true);
    expect(sanitizeFileName("z".repeat(300)).length).toBe(MAX_DEMO_NAME_LENGTH);
  });
  it("folds accents, replaces unicode and only emits safe characters", () => {
    expect(sanitizeFileName("café.jar")).toBe("cafe.jar");
    expect(sanitizeFileName("插件.jar")).toBe("__.jar");
    expect(sanitizeFileName("a<b>:c|d?.jar")).toBe("a_b__c_d_.jar");
    for (const raw of ["Plug in (1).jar", "a$b%c^.jar", "😀.jar", "x\u0301\u0302.jar", "<script>alert(1)</script>.jar"]) {
      expect(sanitizeFileName(raw)).toMatch(SAFE);
    }
  });
});

describe("addDemoFile caps", () => {
  const ok = (f: DemoFile[], name: string, size = 1000) => {
    const r = addDemoFile(f, { name, size });
    if (!r.ok) throw new Error(r.error);
    return r.files;
  };
  it("keeps only name and size", () => {
    const r = addDemoFile(resetDemoFiles(), { name: "My File.jar", size: 2048 });
    expect(r.ok && Object.keys(r.added).sort()).toEqual(["id", "name", "size", "temp"]);
    expect(r.ok && r.added).toMatchObject({ id: "tmp-1", name: "My File.jar", size: 2048, temp: true });
  });
  it("rejects empty and oversized files and does not change the list", () => {
    const f = resetDemoFiles();
    expect(addDemoFile(f, { name: "a.jar", size: 0 })).toMatchObject({ ok: false, error: "empty" });
    expect(addDemoFile(f, { name: "a.jar", size: -5 })).toMatchObject({ ok: false, error: "empty" });
    expect(addDemoFile(f, { name: "a.jar", size: Number.NaN })).toMatchObject({ ok: false, error: "empty" });
    expect(addDemoFile(f, { name: "a.jar", size: MAX_DEMO_FILE_BYTES + 1 })).toMatchObject({ ok: false, error: "tooLarge" });
    expect(addDemoFile(f, { name: "a.jar", size: MAX_DEMO_FILE_BYTES }).ok).toBe(true);
    expect(addDemoFile(f, { name: "a.jar", size: 0 }).files).toEqual(f);
  });
  it("allows at most 8 temporary files, then 12 files in total", () => {
    let f = resetDemoFiles();
    for (let i = 0; i < MAX_DEMO_TEMP_FILES; i++) f = ok(f, `p${i}.jar`);
    expect(addDemoFile(f, { name: "extra.jar", size: 5 })).toMatchObject({ ok: false, error: "tooManyTemp" });
    expect(f.length).toBe(12);
    // total cap: with the list already at 12 the "too many" error wins when temp slots are free
    const full = f.map((x, i) => (i === 5 ? { ...x, temp: false } : x));
    expect(addDemoFile(full, { name: "extra.jar", size: 5 })).toMatchObject({ ok: false, error: "tooMany" });
    expect(MAX_DEMO_FILES).toBe(12);
  });
  it("dedupes names with a numeric suffix, case-insensitively", () => {
    let f = ok(resetDemoFiles(), "LuckPerms-5.4.jar");
    expect(f.at(-1)?.name).toBe("LuckPerms-5.4 (2).jar");
    f = ok(f, "luckperms-5.4.JAR");
    expect(f.at(-1)?.name).toBe("luckperms-5.4 (3).JAR");
    expect(new Set(f.map((x) => x.name.toLowerCase())).size).toBe(f.length);
    f = ok(f, "../../Geyser-Spigot.jar.disabled");
    expect(f.at(-1)?.name).toBe("Geyser-Spigot (2).jar.disabled");
  });
  it("sanitises names it receives", () => {
    const f = ok(resetDemoFiles(), "../../etc/passwd");
    expect(f.at(-1)?.name).toBe("passwd");
  });
  it("ids stay unique after removals", () => {
    let f = ok(ok(resetDemoFiles(), "a.jar"), "b.jar");
    f = removeDemoFile(f, "tmp-1");
    f = ok(f, "c.jar");
    expect(new Set(f.map((x) => x.id)).size).toBe(f.length);
  });
});

describe("mock files, removal, reset", () => {
  it("creates MyPlugin-1.0.jar, then 1.1 ... deterministically", () => {
    let f = resetDemoFiles();
    const names: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = createMockFile(f);
      if (!r.ok) throw new Error(r.error);
      f = r.files;
      names.push(r.added.name);
    }
    expect(names).toEqual(["MyPlugin-1.0.jar", "MyPlugin-1.1.jar", "MyPlugin-1.2.jar"]);
    expect(createMockFile(resetDemoFiles())).toEqual(createMockFile(resetDemoFiles()));
  });
  it("mock files respect the caps", () => {
    let f = resetDemoFiles();
    for (let i = 0; i < MAX_DEMO_TEMP_FILES; i++) {
      const r = createMockFile(f);
      if (!r.ok) throw new Error(r.error);
      f = r.files;
    }
    expect(createMockFile(f)).toMatchObject({ ok: false, error: "tooManyTemp" });
  });
  it("removeDemoFile removes only temporary files", () => {
    const r = createMockFile(resetDemoFiles());
    if (!r.ok) throw new Error(r.error);
    expect(removeDemoFile(r.files, "base-luckperms")).toEqual(r.files);
    expect(removeDemoFile(r.files, r.added.id)).toEqual(resetDemoFiles());
    expect(removeDemoFile(r.files, "unknown")).toEqual(r.files);
  });
  it("resetDemoFiles returns the initial list, deep-equal and not shared", () => {
    const changed = toggleDemoFile(resetDemoFiles(), "base-luckperms");
    expect(resetDemoFiles()).toEqual(resetDemoFiles());
    expect(resetDemoFiles()).not.toEqual(changed);
    const a = resetDemoFiles();
    a[0].name = "mutated";
    expect(resetDemoFiles()[0].name).toBe("LuckPerms-5.4.jar");
  });
  it("hasAddonFile matches catalogue entries to installed jars regardless of version or state", () => {
    const f = resetDemoFiles();
    expect(hasAddonFile(f, "LuckPerms-5.4.131")).toBe(true);
    expect(hasAddonFile(f, "Geyser-Spigot-2.0")).toBe(true);
    expect(hasAddonFile(f, "lithium-fabric-0.12.1")).toBe(false);
  });
});

describe("round 2 edge cases", () => {
  const add = (f: DemoFile[], name: string, size = 1000) => {
    const r = addDemoFile(f, { name, size });
    if (!r.ok) throw new Error(r.error);
    return r.files;
  };
  it("strips zero-width characters and bidi isolates", () => {
    expect(sanitizeFileName("a\u200bb\u200c\u200d.jar")).toBe("ab.jar");
    expect(sanitizeFileName("\u2066evil\u2069.jar")).toBe("evil.jar");
    expect(sanitizeFileName("x\u2067y\u2068z.jar")).toBe("xyz.jar");
    expect(sanitizeFileName("\u200b\u2066\u2069")).toBe("unnamed-file");
  });
  it("toggling x.jar.disabled.jar round-trips", () => {
    let f = add(resetDemoFiles(), "x.jar.disabled.jar");
    const id = f.at(-1)!.id;
    f = toggleDemoFile(f, id);
    expect(f.at(-1)?.name).toBe("x.jar.disabled.jar.disabled");
    f = toggleDemoFile(f, id);
    expect(f.at(-1)?.name).toBe("x.jar.disabled.jar");
  });
  it("handles upper-case extensions and keeps their case", () => {
    let f = add(resetDemoFiles(), "Foo.JAR");
    const id = f.at(-1)!.id;
    expect(enabledCount(f)).toEqual({ enabled: 4, total: 5 });
    f = toggleDemoFile(f, id);
    expect(f.at(-1)?.name).toBe("Foo.JAR.disabled");
    expect(enabledCount(f)).toEqual({ enabled: 3, total: 5 });
    f = toggleDemoFile(f, id);
    expect(f.at(-1)?.name).toBe("Foo.JAR");
    f = toggleDemoFile(add(resetDemoFiles(), "Bar.Jar.DISABLED"), "tmp-1");
    expect(f.at(-1)?.name).toBe("Bar.Jar");
  });
  it("treats x.jar and x.jar.disabled as one plugin, so toggling never collides", () => {
    let f = add(resetDemoFiles(), "Geyser-Spigot.jar");
    expect(f.at(-1)?.name).toBe("Geyser-Spigot (2).jar");
    f = add(f, "LuckPerms-5.4.jar.disabled");
    expect(f.at(-1)?.name).toBe("LuckPerms-5.4 (2).jar.disabled");
    for (const file of f) f = toggleDemoFile(f, file.id);
    expect(new Set(f.map((x) => x.name.toLowerCase().replace(/\.disabled$/, ""))).size).toBe(f.length);
    const dup = add(add(resetDemoFiles(), "a.txt"), "A.TXT");
    expect(dup.at(-1)?.name).toBe("A (2).TXT");
  });
  it("accepts __proto__ and constructor as plain names", () => {
    let f = add(resetDemoFiles(), "__proto__");
    f = add(f, "constructor");
    expect(f.at(-2)?.name).toBe("__proto__");
    expect(f.at(-1)?.name).toBe("constructor");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it("floors the size before validating", () => {
    const f = resetDemoFiles();
    expect(addDemoFile(f, { name: "a.jar", size: 0.5 })).toMatchObject({ ok: false, error: "empty" });
    expect(addDemoFile(f, { name: "a.jar", size: Infinity })).toMatchObject({ ok: false, error: "tooLarge" });
    expect(addDemoFile(f, { name: "a.jar", size: -Infinity })).toMatchObject({ ok: false, error: "empty" });
    expect(addDemoFile(f, { name: "a.jar", size: Number.NaN })).toMatchObject({ ok: false, error: "empty" });
    expect(addDemoFile(f, { name: "a.jar", size: "5" as unknown as number })).toMatchObject({ ok: false, error: "empty" });
    expect(addDemoFile(f, { name: "a.jar", size: 1.9 })).toMatchObject({ ok: true, added: { size: 1 } });
    expect(addDemoFile(f, { name: "a.jar", size: DEFAULT_LIMITS.maxBytes + 0.5 }).ok).toBe(true);
  });
  it("never produces duplicate ids after removing the highest id and adding again", () => {
    let f = add(add(add(resetDemoFiles(), "a.jar"), "b.jar"), "c.jar");
    f = removeDemoFile(f, "tmp-3");
    f = add(f, "d.jar");
    expect(new Set(f.map((x) => x.id)).size).toBe(f.length);
    f = removeDemoFile(f, "tmp-1");
    f = add(f, "e.jar");
    expect(new Set(f.map((x) => x.id)).size).toBe(f.length);
  });
  it("custom limits make every cap branch reachable", () => {
    const small = { maxFiles: 5, maxTemp: 3, maxBytes: 1_000_000 };
    const base = resetDemoFiles();
    expect(addDemoFile(base, { name: "a.jar", size: 1_000_001 }, small)).toMatchObject({ ok: false, error: "tooLarge" });
    const one = addDemoFile(base, { name: "a.jar", size: 1000 }, small);
    expect(one.ok).toBe(true);
    // 4 base + 1 = 5 files: the total cap fires while temp slots are still free
    expect(addDemoFile(one.files, { name: "b.jar", size: 5 }, small)).toMatchObject({ ok: false, error: "tooMany" });
    expect(createMockFile(one.files, small)).toMatchObject({ ok: false, error: "tooMany" });
    const roomy = { maxFiles: 50, maxTemp: 1, maxBytes: 1_000_000 };
    expect(addDemoFile(one.files, { name: "b.jar", size: 5 }, roomy)).toMatchObject({ ok: false, error: "tooManyTemp" });
  });
});

describe("splitDisabledName", () => {
  const f = (name: string): DemoFile => ({ id: "t", name, size: 1, temp: true });
  it("returns the real-case suffix only for disabled jars", () => {
    expect(splitDisabledName(f("A.JAR.DISABLED"))).toEqual({ base: "A.JAR", suffix: ".DISABLED" });
    expect(splitDisabledName(f("a.jar.Disabled"))).toEqual({ base: "a.jar", suffix: ".Disabled" });
    expect(splitDisabledName(f("x.jar.disabled"))).toEqual({ base: "x.jar", suffix: ".disabled" });
  });
  it("has no suffix for enabled jars and other files", () => {
    for (const n of ["x.jar.disabled.jar", "a.txt", "Foo.disabled", "x.JAR"]) expect(splitDisabledName(f(n)), n).toEqual({ base: n, suffix: "" });
  });
  it("base + suffix always rebuilds the name", () => {
    for (const n of ["A.JAR.DISABLED", "a.jar.Disabled", "x.jar.disabled", "x.jar.disabled.jar", "a.txt", "Foo.disabled", "", "..disabled"]) {
      const { base, suffix } = splitDisabledName(f(n));
      expect(base + suffix).toBe(n);
    }
    for (const file of resetDemoFiles()) expect(splitDisabledName(file).base + splitDisabledName(file).suffix).toBe(file.name);
  });
});
