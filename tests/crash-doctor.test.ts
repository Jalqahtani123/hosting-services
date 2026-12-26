import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DICT } from "@/lib/i18n-dict";
import { diagnose as crashText } from "@/lib/crash-diagnosis";
import { buildCrashDetail, MAX_CRASH_DETAIL, OOM_KILLED_LINE, redactCrashDetail, resolveCrash, tagTitle } from "@/lib/crash-detail";
import { cleanLine, diagnoseLog, type Diagnosis } from "@/lib/log-diagnosis";
import { detectOom } from "@/lib/crash-diagnosis";
import { I18nProvider } from "@/components/i18n-provider";
import { CrashBanner } from "@/components/panel/crash-banner";
import { DiagnoseCard } from "@/components/panel/diagnose-card";

vi.mock("@/actions/tools", () => ({ acceptEula: async () => ({ ok: true }), setJavaVersion: async () => ({ ok: true }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

/**
 * Timing checks must not fail on a slow or noisy CI runner, but must still catch a quadratic pattern (the original bugs took 5 to 90 s).
 * So: warm up, take the best of 3 runs, and (1) compare the same input at 500 and 2000 characters per line, where linear work grows about 4x
 * and quadratic about 16x (the small time has a 50 ms floor so a tiny baseline can't make the ratio noisy), and (2) keep a generous absolute
 * ceiling that is still far below the old pathological times.
 */
const CEILING_MS = 5000;
const bestMs = (run: () => void, runs = 3): number => {
  run();
  let best = Infinity;
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    run();
    best = Math.min(best, performance.now() - t);
  }
  return best;
};
function expectLinearInLineLength(label: string, lineOf: (chars: number) => string, run: (lines: string[]) => void, count = 1000): void {
  const small = Array.from({ length: count }, () => lineOf(500));
  const big = Array.from({ length: count }, () => lineOf(2000));
  const tSmall = bestMs(() => run(small));
  const tBig = bestMs(() => run(big));
  expect(tBig, `${label}: ${tBig.toFixed(0)} ms`).toBeLessThan(CEILING_MS);
  expect(tBig / Math.max(tSmall, 50), `${label}: ${tSmall.toFixed(0)} ms -> ${tBig.toFixed(0)} ms for 4x longer lines`).toBeLessThan(10);
}

const DIR = "tests/fixtures/logs";
const fixture = (name: string) => readFileSync(`${DIR}/${name}.txt`, "utf8").split("\n");
const ids = (d: Diagnosis[]) => d.map((x) => x.id);
const find = (d: Diagnosis[], id: string) => d.find((x) => x.id === id);
const ARABIC = /[\u0600-\u06FF]/;
const vars = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

/** Anything that would be a leak if it reached a customer: host paths, IPs, tokens, emails, passwords. */
const LEAKS = [/\/(?:srv|home|data|etc|var|root|usr|opt|tmp)\//, /[A-Za-z]:\\/, /\b\d{1,3}(?:\.\d{1,3}){3}\b/, /ghp_/, /@[\w-]+\.\w/, /hunter2/, /pterodactyl|volumes\/|node-07|\.internal/i];
const expectNoLeak = (value: unknown) => {
  const s = JSON.stringify(value);
  for (const re of LEAKS) expect(s, String(re)).not.toMatch(re);
};

describe("crash doctor: real log excerpts", () => {
  const EXPECT: Record<string, string[]> = {
    "oom-heap-space": ["oom"],
    "exit-137": ["oom-killed"],
    "killed-line": ["oom-killed"],
    "java-class-65-on-17": ["java-version"],
    "java-requires-21": ["java-version"],
    "java-17-or-newer": ["java-version"],
    "fabric-missing-dependency": ["missing-dependency"],
    "forge-missing-mandatory": ["missing-dependency"],
    "bukkit-unknown-dependency": ["missing-dependency"],
    "class-not-found-plugin": ["class-not-found"],
    "class-not-found-mod": ["class-not-found"],
    "class-not-found-with-noclassdef": ["no-class-def"],
    "yaml-exception-config": ["config-invalid"],
    "yaml-tab-spigot": ["config-invalid"],
    "json-fabric-config": ["config-invalid"],
    "toml-forge-config": ["config-invalid"],
    "toml-parse-error": ["config-invalid"],
    "invalid-level-type": ["server-properties-invalid"],
    "datapack-failure": ["datapack-failed"],
    "world-missing": ["world-missing"],
    "port-in-use": ["port-in-use"],
    eula: ["eula"],
  };
  for (const [name, want] of Object.entries(EXPECT)) {
    it(`${name}: ${want.join(", ")}`, () => {
      const found = diagnoseLog(fixture(name));
      for (const id of want) expect(ids(found), name).toContain(id);
      for (const d of found) expect(d.steps?.length, d.id).toBeGreaterThan(0);
    });
  }

  it("healthy logs with ordinary warnings produce no finding at all", () => {
    for (const name of ["healthy-with-warnings", "healthy-fabric-warnings", "java-info-only", "class-not-found-harmless"]) {
      expect(diagnoseLog(fixture(name)), name).toEqual([]);
    }
  });

  it("a NoClassDefFoundError and its ClassNotFoundException cause make one finding, not two", () => {
    expect(ids(diagnoseLog(fixture("class-not-found-with-noclassdef")))).toEqual(["no-class-def"]);
  });

  it("an invalid level-type is named and the startup-failed fallback stays quiet when a cause is known", () => {
    const found = diagnoseLog(fixture("invalid-level-type"));
    expect(find(found, "server-properties-invalid")?.title).toContain("level-type");
    expect(find(found, "server-properties-invalid")?.fix).toMatchObject({ tool: "properties", action: "openProperties" });
    expect(ids(found)).not.toContain("startup-failed");
  });

  it("startup-failed appears only when nothing else explains it", () => {
    expect(ids(diagnoseLog(["[ERROR]: Failed to start the minecraft server"]))).toEqual(["startup-failed"]);
  });
});

describe("crash doctor: out of memory kills", () => {
  it("a bare Killed line or a shell 'Killed' is a bad finding that only suggests RAM (never applies it)", () => {
    for (const name of ["killed-line"]) {
      const d = find(diagnoseLog(fixture(name)), "oom-killed")!;
      expect(d.severity).toBe("bad");
      expect(d.fix).toEqual({ label: "Add more RAM", tool: "billing", action: "openBilling" });
    }
  });
  it("exit code 137 alone is only a warning that mentions the Kill button", () => {
    const d = find(diagnoseLog(fixture("exit-137")), "oom-killed")!;
    expect(d.severity).toBe("warn");
    expect(d.detail).toContain("did not press Kill");
  });
  it("Docker's OOMKilled and the kernel OOM killer count; 'OOMKilled: false' does not", () => {
    expect(ids(diagnoseLog([OOM_KILLED_LINE]))).toContain("oom-killed");
    expect(ids(diagnoseLog(["Out of memory: Killed process 4123 (java) total-vm:9GB"]))).toContain("oom-killed");
    expect(diagnoseLog(["State: OOMKilled: false"])).toEqual([]);
    expect(diagnoseLog(["[10:00:00] [Server thread/INFO]: Killed"])).toEqual([]);
    expect(diagnoseLog(["Process finished with exit code 1370"])).toEqual([]);
  });
  it("a Java OutOfMemoryError keeps the existing oom finding and is not doubled", () => {
    expect(ids(diagnoseLog(["java.lang.OutOfMemoryError: Java heap space", "Killed"]))).toEqual(["oom"]);
  });
});

describe("crash doctor: wrong Java in words and class versions", () => {
  it("'requires Java 21' points at the existing setJava fix", () => {
    const j = find(diagnoseLog(fixture("java-requires-21")), "java-version")!;
    expect(j.title).toContain("Java 21");
    expect(j.fix).toMatchObject({ tool: "java", action: "setJava", value: "21" });
  });
  it("'requires at least Java 17' and 'Java 17 or newer is required'", () => {
    expect(find(diagnoseLog(fixture("java-17-or-newer")), "java-version")!.fix?.value).toBe("17");
    expect(find(diagnoseLog(["[ERROR]: Java 17 or newer is required to run this plugin"]), "java-version")!.fix?.value).toBe("17");
    expect(find(diagnoseLog(["[ERROR]: Minecraft 1.21 requires running the server with Java 21 or above"]), "java-version")!.fix?.value).toBe("21");
  });
  it("class versions 65-69 map to Java 21-25, and 66+ round to the closest Java we offer", () => {
    const value = (v: number) => find(diagnoseLog([`UnsupportedClassVersionError: X (class file version ${v}.0)`]), "java-version")!.fix?.value;
    expect(value(65)).toBe("21");
    expect(value(66)).toBe("25");
    expect(value(69)).toBe("25");
  });
  it("information lines and absurd numbers are ignored", () => {
    expect(diagnoseLog(["[10:00:00] [Server thread/INFO]: this feature requires Java 21"])).toEqual([]);
    expect(diagnoseLog(["[ERROR]: requires Java 2"])).toEqual([]);
    expect(diagnoseLog(["[ERROR]: requires Java 999"])).toEqual([]);
  });
});

describe("crash doctor: missing dependencies", () => {
  it("names the Fabric, Forge and Bukkit dependencies", () => {
    expect(find(diagnoseLog(fixture("fabric-missing-dependency")), "missing-dependency")!.title).toContain("fabric-api");
    expect(find(diagnoseLog(fixture("forge-missing-mandatory")), "missing-dependency")!.title).toContain("geckolib");
    expect(find(diagnoseLog(fixture("bukkit-unknown-dependency")), "missing-dependency")!.title).toContain("Vault");
    expect(find(diagnoseLog(["[ERROR]: Could not find required mod: fabric-api"]), "missing-dependency")!.title).toContain("fabric-api");
    expect(find(diagnoseLog(["Mod foo requires bar 1.0 or above", "Currently, bar is not installed"]), "missing-dependency")!.title).toContain("bar");
  });
  it("ClassNotFoundException is classified as plugin, mod or library", () => {
    const kind = (name: string) => find(diagnoseLog(fixture(name)), "class-not-found")!.dk;
    expect(kind("class-not-found-plugin")).toBe("dx.class-not-found.d.library");
    expect(kind("class-not-found-mod")).toBe("dx.class-not-found.d.mod");
    expect(find(diagnoseLog(["[ERROR]: Could not load 'plugins/QW.jar' in folder 'plugins'", "java.lang.ClassNotFoundException: com.example.quest.Main"]), "class-not-found")!.dk).toBe("dx.class-not-found.d.plugin");
  });
  it("a lone ClassNotFoundException at INFO / WARN with no failed load next to it is ignored", () => {
    expect(diagnoseLog(["[10:00:00] [Server thread/WARN]: optional hook: java.lang.ClassNotFoundException: a.b.C"])).toEqual([]);
  });
});

describe("crash doctor: bad config", () => {
  it("YAML: names the config file as a safe relative path and opens Files (never edits)", () => {
    const d = find(diagnoseLog(["[ERROR]: Cannot load plugins/Essentials/config.yml", "org.bukkit.configuration.InvalidConfigurationException: while parsing a block mapping"]), "config-invalid")!;
    expect(d.title).toBe("plugins/Essentials/config.yml has a mistake in it");
    expect(d.fix).toEqual({ label: "Open Files", tool: "files", action: "openFiles" });
    expect(d.steps?.find((s) => s.id === "open")?.copy).toBe("plugins/Essentials/config.yml");
  });
  it("host paths shrink to the bare file name and '..' paths are never echoed", () => {
    const d = find(diagnoseLog(fixture("yaml-exception-config")), "config-invalid")!;
    expect(d.title).toBe("config.yml has a mistake in it");
    expect(JSON.stringify(d)).not.toContain("/srv");
    const bad = find(diagnoseLog(["[ERROR]: Cannot load ../../etc/shadow.yml", "InvalidConfigurationException: while parsing a block mapping"]), "config-invalid")!;
    expect(bad.title).not.toContain("..");
    expect(bad.title).not.toContain("etc");
  });
  it("TOML and JSON errors are told apart", () => {
    expect(find(diagnoseLog(fixture("toml-parse-error")), "config-invalid")!.dk).toBe("dx.config-invalid.d.toml");
    expect(find(diagnoseLog(["[ERROR]: Failed to parse ops.json", "com.google.gson.JsonSyntaxException: Expected name at line 3"]), "config-invalid")!.dk).toBe("dx.config-invalid.d.json");
  });
  it("a datapack JSON error is a datapack finding, a broken plugin.yml is not a config finding", () => {
    expect(ids(diagnoseLog(fixture("datapack-failure")))).toEqual(["datapack-failed"]);
    expect(diagnoseLog(["[ERROR]: Could not load 'plugins/Old.jar' in folder 'plugins'", "org.bukkit.plugin.InvalidDescriptionException: org.yaml.snakeyaml.error.YAMLException: while parsing a block mapping in plugin.yml"])).toEqual([]);
  });
  it("a missing world is not reported as a damaged one", () => {
    expect(ids(diagnoseLog(fixture("world-missing")))).toEqual(["world-missing"]);
    expect(ids(diagnoseLog(["Failed to read level.dat, world may be corrupt"]))).toEqual(["world-corrupt"]);
  });
  it("a bad server-port never echoes the number and offers no fix", () => {
    const d = find(diagnoseLog(["[ERROR]: server-port is invalid: 99999 must be between 1 and 65535"]), "server-properties-invalid")!;
    expect(d.fix).toBeUndefined();
    expect(JSON.stringify(d)).not.toContain("99999");
  });
});

describe("crash doctor: customer safety and robustness", () => {
  it("nothing in any fixture's findings carries host paths, IPs, tokens, emails or passwords", () => {
    for (const f of readdirSync(DIR)) expectNoLeak(diagnoseLog(readFileSync(`${DIR}/${f}`, "utf8").split("\n")));
  });
  it("the leaky fixture still finds the problems", () => {
    const found = diagnoseLog(fixture("leaky-host-details"));
    expect(ids(found)).toEqual(expect.arrayContaining(["oom-killed", "missing-dependency", "config-invalid"]));
    expectNoLeak(found);
  });
  it("huge, odd and binary lines stay fast and never throw", () => {
    const evil = [
      "a".repeat(5000),
      " ".repeat(5000),
      "[".repeat(3000),
      `${"Killed ".repeat(400)}`,
      `java.lang.ClassNotFoundException: ${"a.".repeat(1500)}`,
      `Could not load ${"x ".repeat(1500)}.yml`,
      `exit code ${"0".repeat(3000)}137`,
      `requires ${"Java ".repeat(500)}`,
      `Cannot load ${" ".repeat(3000)}config.yml`,
      `${"/".repeat(3000)}config.yml`,
      `${"x/".repeat(1000)}a.yml`,
      "\u0000\u0001\u0002\ud800\udfff\u202e\ufeff".repeat(400),
      String.fromCharCode(...Array.from({ length: 2000 }, (_, i) => (i * 7919) % 65535)),
    ];
    const lines = Array.from({ length: 4000 }, (_, i) => evil[i % evil.length]);
    const t = performance.now();
    const found = diagnoseLog(lines);
    expect(performance.now() - t).toBeLessThan(CEILING_MS);
    expect(Array.isArray(found)).toBe(true);
    expectNoLeak(found);
    expect(() => diagnoseLog([null as unknown as string, undefined as unknown as string, 5 as unknown as string])).not.toThrow();
  });
  it("only the newest 3000 lines are read", () => {
    const old = ["java.lang.OutOfMemoryError: Java heap space", ...Array.from({ length: 3000 }, () => "[INFO]: ok")];
    expect(diagnoseLog(old)).toEqual([]);
    expect(ids(diagnoseLog([...Array.from({ length: 3000 }, () => "[INFO]: ok").slice(1), "java.lang.OutOfMemoryError: Java heap space"]))).toEqual(["oom"]);
  });
});

describe("crash detail: tag, redaction and old rows", () => {
  it("tags the best cause and stores one redacted line within 300 characters", () => {
    const lines = fixture("leaky-host-details");
    const { detail, best } = buildCrashDetail(lines, lines[1]);
    expect(best).not.toBeNull();
    expect(detail!.length).toBeLessThanOrEqual(MAX_CRASH_DETAIL);
    expect(detail).toMatch(/^\[[a-z-]+\] /);
    expectNoLeak(detail);
  });
  it("without a finding it stores the redacted error line, and null when there is none", () => {
    const r = buildCrashDetail(["[ERROR]: boom at /srv/mc/node-07/plugins/X.jar from 10.1.2.3"], "[ERROR]: boom at /srv/mc/node-07/plugins/X.jar from 10.1.2.3");
    expect(r.best).toBeNull();
    expect(r.detail).toBe("[ERROR]: boom at X.jar from [ip]");
    expect(buildCrashDetail([], null)).toEqual({ detail: null, best: null });
  });
  it("tick lag alone never becomes the cause of a crash", () => {
    const lag = Array.from({ length: 30 }, () => "[WARN]: Can't keep up! Is the server overloaded? Running 2100ms behind");
    expect(buildCrashDetail(lag, null).best).toBeNull();
  });
  it("resolves a tagged row to the finding the stored line proves", () => {
    const { detail } = buildCrashDetail(fixture("java-class-65-on-17"), null);
    const v = resolveCrash(detail);
    expect(v.tag).toBe("java-version");
    expect(v.finding?.id).toBe("java-version");
    expect(v.finding?.fix?.value).toBe("21");
  });
  it("resolves an old raw row (re-cleaned, re-diagnosed) and ignores unknown or hostile tags", () => {
    const old = resolveCrash("[10:00:00] [Server thread/ERROR]: java.lang.OutOfMemoryError: Java heap space at /srv/mc/x.jar 10.0.0.9");
    expect(old.tag).toBeNull();
    expect(old.finding?.id).toBe("oom");
    expectNoLeak(old.line);
    expect(resolveCrash("[constructor] hello").tag).toBeNull();
    expect(resolveCrash("[__proto__] hello").tag).toBeNull();
    expect(resolveCrash(null)).toEqual({ tag: null, line: null, finding: null });
    expect(resolveCrash("").line).toBeNull();
    expect(resolveCrash("x".repeat(100_000)).line!.length).toBeLessThanOrEqual(MAX_CRASH_DETAIL);
  });
  it("a tag whose line alone can't rebuild the finding still has a translated title", () => {
    const v = resolveCrash("[world-missing] something unrelated");
    expect(v.tag).toBe("world-missing");
    expect(v.finding).toBeNull();
    expect(tagTitle("en", v.tag)).toBe("The server could not find its world");
    expect(ARABIC.test(tagTitle("ar", v.tag)!)).toBe(true);
    expect(tagTitle("en", "nope")).toBeNull();
  });
});

describe("crash banner", () => {
  const crash = (detail: string | null, extra: Partial<{ kind: "CRASH" | "OOM"; restarted: boolean }> = {}) => ({ kind: "CRASH" as const, restarted: true, createdAt: new Date(Date.now() - 60_000).toISOString(), detail, ...extra });
  const render = (c: ReturnType<typeof crash>, lang: "en" | "ar" = "en", locks?: Record<string, string | null>) =>
    renderToStaticMarkup(createElement(I18nProvider, { lang, children: createElement(CrashBanner, { crash: c, onTool: () => {}, onDiagnose: () => {}, locks }) }));

  it("keeps role=alert, has a 44px dismiss target and a Diagnose button", () => {
    const html = render(crash("[oom] java.lang.OutOfMemoryError: Java heap space", { kind: "OOM" }));
    expect(html).toContain('role="alert"');
    expect(html).toMatch(/min-h-11 min-w-11[^"]*"[^>]*aria-label="Dismiss crash notice"/);
    expect(html).toContain('data-testid="crash-diagnose"');
    expect(html).toContain("Diagnose");
  });
  it("shows the diagnoser's cause (same text as the card) for tagged and old rows", () => {
    const html = render(crash("[oom] java.lang.OutOfMemoryError: Java heap space", { kind: "OOM" }));
    expect(html).toContain("Most likely cause");
    expect(html).toContain("The server ran out of memory");
    expect(html).toContain("Add more RAM");
    expect(html).not.toContain("Upgrade RAM");
    const old = render(crash("[Server thread/ERROR]: java.lang.UnsupportedClassVersionError: X (class file version 65.0)"));
    expect(old).toContain("This server needs Java 21 or newer");
  });
  it("falls back to the generic, translated crash text when nothing is known", () => {
    const html = render(crash(null));
    expect(html).toContain(crashText("CRASH", true, false).title);
    expect(html).toContain(crashText("CRASH", true, false).tips[0]);
    expect(html).not.toContain("Most likely cause");
    expect(html).not.toContain("<pre");
  });
  it("redacts old raw rows when rendering", () => {
    const html = render(crash("[ERROR]: failed at /srv/mc/node-07/plugins/Shop.jar from 10.1.2.3 token=abcd1234"));
    expect(html).toContain("Shop.jar");
    for (const re of [/\/srv\//, /10\.1\.2\.3/, /abcd1234/]) expect(html).not.toMatch(re);
  });
  it("Arabic: title, cause and buttons are Arabic and the raw log line stays LTR", () => {
    const html = render(crash("[oom] java.lang.OutOfMemoryError: Java heap space", { kind: "OOM" }), "ar");
    expect(html).toContain(DICT["panel.crash.cause"].ar);
    expect(html).toContain(DICT["dx.oom.t"].ar);
    expect(html).toContain(DICT["panel.crash.diagnose"].ar);
    expect(html).toContain('<pre dir="ltr"');
    expect(html).not.toContain("Most likely cause");
  });
  it("generic loop text is translated and a locked tool disables its button", () => {
    const html = render(crash(null, { restarted: false }), "ar", { profiler: "locked" });
    expect(html).toContain(DICT["panel.crash.t.loop"].ar);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="crash-lock"/);
  });
  it("panel.crash.* EN equals the English crash text, and every key has Arabic with the same placeholders", () => {
    const loop = crashText("CRASH", false, true);
    expect(DICT["panel.crash.t.loop"].en).toBe(loop.title);
    expect(DICT["panel.crash.b.loop"].en).toBe(loop.body);
    loop.tips.forEach((tip, i) => expect(DICT[`panel.crash.tip.loop.${i + 1}`].en).toBe(tip));
    const oom = crashText("OOM", true, false);
    expect(DICT["panel.crash.t.oomR"].en).toBe(oom.title);
    expect(DICT["panel.crash.b.oom"].en).toBe(oom.body);
    oom.tips.forEach((tip, i) => expect(DICT[`panel.crash.tip.oom.${i + 1}`].en).toBe(tip));
    const crash2 = crashText("CRASH", true, false);
    expect(DICT["panel.crash.t.crashR"].en).toBe(crash2.title);
    expect(DICT["panel.crash.b.crash"].en).toBe(crash2.body);
    crash2.tips.forEach((tip, i) => expect(DICT[`panel.crash.tip.crash.${i + 1}`].en).toBe(tip));
    for (const k of Object.keys(DICT).filter((k) => k.startsWith("panel.crash."))) {
      expect(ARABIC.test(DICT[k].ar), k).toBe(true);
      expect(DICT[k].ar, k).not.toBe(DICT[k].en);
      expect(vars(DICT[k].ar), k).toBe(vars(DICT[k].en));
    }
  });
});

describe("diagnose card: fixes respect permissions", () => {
  const eula = ["You need to agree to the EULA in order to run the server."];
  const java = ["UnsupportedClassVersionError: X (class file version 65.0)"];
  const render = (lines: string[], locks?: Record<string, string | null>, lang?: "en" | "ar") =>
    renderToStaticMarkup(createElement(DiagnoseCard, { serverId: "s1", lines, locks, onTool: () => {}, onClose: () => {}, ...(lang ? { lang } : {}) }));
  const fixButton = (html: string, testId: string) => html.slice(html.indexOf(`data-testid="${testId}"`)).match(/<button[^>]*btn-ghost[^>]*>/)![0];

  it("without the files permission the EULA fix is disabled and explains why", () => {
    const html = render(eula, { files: "You don't have permission for this, ask the server owner." });
    expect(fixButton(html, "diagnosis-eula")).toContain('disabled=""');
    expect(html).toContain('data-testid="diagnosis-lock-eula"');
    expect(html).toContain("This fix is not available to you right now");
  });
  it("without the properties permission the Java fix is disabled; with it, enabled", () => {
    expect(fixButton(render(java, { java: "no" }), "diagnosis-java-version")).toContain('disabled=""');
    const ok = render(java, { java: null });
    expect(fixButton(ok, "diagnosis-java-version")).not.toContain("disabled");
    expect(ok).not.toContain("diagnosis-lock-");
  });
  it("the lock explanation is localized and the buttons keep their 44px touch height", () => {
    const html = render(eula, { files: "x" }, "ar");
    expect(html).toContain(DICT["dx.ui.noPerm"].ar);
    expect(fixButton(html, "diagnosis-eula")).toContain("min-h-11");
  });
  it("new findings open their tool (Files / Server Properties) with localized labels", () => {
    const html = render(["Cannot load plugins/A/config.yml", "InvalidConfigurationException: while parsing a block mapping"], undefined, "ar");
    expect(html).toContain(DICT["dx.fix.files"].ar);
  });
});

describe("crash doctor: adversarial performance (no quadratic patterns)", () => {
  const PREFIXES = [
    "requires", "This plugin requires", "Mod 'a' requires", "Mod ID: '", "Mod ID:", "Could not find required mod ", "Cannot load plugins/a/config.yml ", "Cannot load ", "Failed to load config ",
    "[ERROR] Failed to load config ", "YAMLException ", "TomlParseError ", "JsonSyntaxException ", "Failed to load", "Failed to parse", "exit code", "exited with code", "Killed", "line 1: 12 ",
    "java.lang.ClassNotFoundException: ", "java.lang.NoClassDefFoundError: ", "Unsupported API version", "Missing or unsupported mandatory dependencies: ", "Install ", "Disabling ", "Currently, ",
    "Java ", "Unknown dependency ", "UnknownDependencyException: ", "Chunk file at ", "Failed to load chunk ", "Region file ", "level.dat ", "Can't keep up! Is the server overloaded? Running ",
    "Unexpected character (", "Unknown level type ", "server-port ", "Couldn't parse data file ", "Failed to load datapack file/", "while parsing a ", "Out of memory: ", "[Server thread/ERROR]: ",
    "OutOfMemoryError: ", "Steve issued server command: ", "requires version ", "Could not load 'plugins/", "Error occurred while enabling ", "UnsupportedClassVersionError: ",
  ];
  const FILLERS = [" ", "''''", "1234567890", "a ", "a-a.", "a:", "x://", "REP"];
  const lineOf = (p: string, f: string) => (f === "REP" ? p.repeat(Math.ceil(2000 / p.length)) : p + f.repeat(Math.ceil(2000 / f.length))).slice(0, 2000);

  it("every detector prefix x filler stays fast for diagnoseLog, cleanLine and buildCrashDetail (40 lines x 2000 chars)", () => {
    const slow: string[] = [];
    for (const p of PREFIXES) {
      for (const f of FILLERS) {
        const lines = Array.from({ length: 40 }, () => lineOf(p, f));
        const t = performance.now();
        diagnoseLog(lines);
        for (const l of lines) cleanLine(l);
        buildCrashDetail(lines, lines[0]);
        const ms = performance.now() - t;
        // generous: a quadratic case takes seconds here, a slow CI runner only a few times longer than a laptop
        if (ms > 2000) slow.push(`${JSON.stringify(p)} x ${JSON.stringify(f)}: ${ms.toFixed(0)}ms`);
      }
    }
    expect(slow).toEqual([]);
  }, 120_000);

  it("regression: config and lag prefixes with 'a-a.' are linear in line length (was 90 s per 3000 lines)", () => {
    for (const p of ["[ERROR] Failed to load config ", "Cannot load plugins/a/config.yml ", "YAMLException ", "Can't keep up! Is the server overloaded? Running "]) {
      expectLinearInLineLength(p, (n) => lineOf(p, "a-a.").slice(0, n), (lines) => {
        diagnoseLog(lines);
        buildCrashDetail(lines, null);
      });
    }
  });

  it("regression: 'requires' + spaces is linear in line length (was ~5 s per 3000 lines)", () => {
    expectLinearInLineLength("requires", (n) => `requires${" ".repeat(n - 8)}`, (lines) => void diagnoseLog(lines));
    expectLinearInLineLength("requires/buildCrashDetail", (n) => `requires${" ".repeat(n - 8)}`, (lines) => void buildCrashDetail(lines, null));
  });
  it("regression: repeated Mod ID quote is linear in line length", () => {
    expectLinearInLineLength("Mod ID: '", (n) => lineOf("Mod ID: '", "REP").slice(0, n), (lines) => void diagnoseLog(lines));
  });
});

describe("crash doctor: player chat never creates a finding", () => {
  const CHAT = [
    "[12:00:00] [Server thread/INFO]: <Steve> OOMKilled lol",
    "[12:00:00] [Server thread/INFO]: <Steve> killed by out of memory",
    "[12:00:00] [Server thread/INFO]: <Steve> process exited with code 137",
    "[12:00:00] [Async Chat Thread - #1/INFO]: [Admin] Steve: Killed",
    "[12:00:00 INFO]: [Server] Killed",
    "[12:00:00 INFO]: [Not Secure] <Steve> java.lang.OutOfMemoryError: Java heap space",
    "[12:00:00 INFO]: Steve was killed by memory limit",
    "[12:00:00 INFO]: <Steve> You need to agree to the EULA",
    "[12:00:00 INFO]: <Steve> Address already in use",
    "[12:00:00 INFO]: <Steve> Could not find level.dat",
    "[12:00:00 INFO]: <Steve> level.dat is corrupt",
    "[12:00:00 INFO]: [Server] YAMLException while parsing a block mapping in plugins/Foo/config.yml",
  ];
  it("each chat, say or death line gives no finding, and detectOom ignores it", () => {
    for (const l of CHAT) {
      expect(diagnoseLog([l]), l).toEqual([]);
      expect(detectOom([l]), l).toBe(false);
    }
  });
  it("the same text as a real server line still does", () => {
    expect(ids(diagnoseLog(["[12:00:00 ERROR]: java.lang.OutOfMemoryError: Java heap space"]))).toContain("oom");
    expect(ids(diagnoseLog(["[12:00:00 ERROR]: process exited with code 137"]))).toContain("oom-killed");
    expect(ids(diagnoseLog(["Killed"]))).toContain("oom-killed");
    expect(ids(diagnoseLog(["[12:00:00 ERROR]: OOMKilled"]))).toContain("oom-killed");
    expect(ids(diagnoseLog(["[12:00:00 INFO]: You need to agree to the EULA"]))).toContain("eula");
    expect(ids(diagnoseLog(["[12:00:00 ERROR]: Could not find level.dat"]))).toContain("world-missing");
  });
  it("realistic multi-line Bukkit, Fabric and Forge config errors are found, with the file named", () => {
    expect(find(diagnoseLog(fixture("yaml-tab-spigot")), "config-invalid")?.title).toBe("plugins/Foo/config.yml has a mistake in it");
    expect(find(diagnoseLog(fixture("json-fabric-config")), "config-invalid")).toMatchObject({ dk: "dx.config-invalid.d.json", title: "config/lithium.json has a mistake in it" });
    expect(find(diagnoseLog(fixture("toml-forge-config")), "config-invalid")).toMatchObject({ dk: "dx.config-invalid.d.toml", title: "config/ftbessentials-server.toml has a mistake in it" });
  });
});

describe("cleanLine masking", () => {
  it("masks IPv6 (with ports and zones) but not timestamps", () => {
    expect(cleanLine("connect [2001:db8::1]:25565 failed")).not.toContain("2001");
    expect(cleanLine("bound fe80::1%eth0 ok")).not.toContain("fe80");
    expect(cleanLine("addr 2001:0db8:85a3:0000:0000:8a2e:0370:7334 x")).not.toContain("8a2e");
    expect(cleanLine("[12:34:56] done at 12:34:56")).toBe("[12:34:56] done at 12:34:56");
  });
  it("masks internal hostnames and URLs with host:port, keeps Java class names", () => {
    const out = cleanLine("UnknownHostException: node-3.internal.driftpvp.net; https://panel.internal.example.com:3084/api/x");
    expect(out).not.toMatch(/driftpvp|internal|example\.com|3084/);
    expect(cleanLine("org.bukkit.plugin.UnknownDependencyException: Vault")).toBe("org.bukkit.plugin.UnknownDependencyException: Vault");
  });
  it("strips ANSI colour codes, with or without the ESC byte", () => {
    expect(cleanLine("\u001b[31mERROR\u001b[0m boom [32mgreen[0m")).toBe("ERROR boom green");
  });
});

describe("crash detail sent to the browser", () => {
  it("redactCrashDetail cleans old raw rows, keeps tags, and gives null for nothing", () => {
    expect(redactCrashDetail("[ERROR]: at /srv/mc/node-07/x.jar from 10.1.2.3")).toBe("[ERROR]: at x.jar from [ip]");
    expect(redactCrashDetail("[oom] boom 10.1.2.3")).toBe("[oom] boom [ip]");
    expect(redactCrashDetail(null)).toBeNull();
  });
  it("the banner explains a locked button in visible text", () => {
    const html = renderToStaticMarkup(createElement(I18nProvider, { lang: "en", children: createElement(CrashBanner, { crash: { kind: "CRASH", restarted: true, createdAt: new Date().toISOString(), detail: null }, onTool: () => {}, onDiagnose: () => {}, locks: { profiler: "x" } }) }));
    expect(html).toContain('data-testid="crash-lock"');
    expect(html).toContain('aria-describedby="crash-lock"');
  });
});

describe("crash doctor: player-controlled and server lines", () => {
  const PLAYER = [
    "[12:00:00 INFO]: Steve issued server command: /OOMKilled",
    "[12:00:00 INFO]: Steve issued server command: /eula=false",
    "[12:00:00 INFO]: Steve lost connection: java.lang.OutOfMemoryError: Java heap space",
    "[12:00:00 INFO]: Disconnecting Steve (/1.2.3.4:5555): java.lang.OutOfMemoryError",
    "[12:00:00 INFO]: <Steve> UnsupportedClassVersionError class file version 65.0",
    "[12:00:00 INFO]: <Steve> java.lang.NoClassDefFoundError: x/Y",
    "[12:00:00 INFO]: <Steve> Unknown dependency Vault",
    "[12:00:00 INFO]: <Steve> Chunk file at 1 is in the wrong location",
    "[12:00:00 INFO]: <Steve> Can't keep up! Is the server overloaded? Running 9000ms behind",
    "[12:00:00 INFO]: <Steve> Unsupported API version 1.21",
  ];
  it("player-originated lines give no finding", () => {
    for (const l of PLAYER) expect(diagnoseLog([l]), l).toEqual([]);
  });
  it("the same text from the server (ERROR level, plugin or shell subjects) is still diagnosed", () => {
    expect(ids(diagnoseLog(["[12:00:00] [Server thread/ERROR]: <MyPlugin> java.lang.OutOfMemoryError: Java heap space"]))).toContain("oom");
    expect(ids(diagnoseLog(["[12:00:00 ERROR]: <Vault> java.lang.NoClassDefFoundError: x/Y"]))).toContain("no-class-def");
    expect(ids(diagnoseLog(["[12:00:00 ERROR]: <Essentials> Failed to load config.yml", "YAMLException: while parsing a block mapping"]))).toContain("config-invalid");
    expect(ids(diagnoseLog(["java.lang.NoClassDefFoundError: <init>"]))).toContain("no-class-def");
    expect(ids(diagnoseLog(["[12:00:00 ERROR]: Server was killed by OOM: memory limit"]))).toContain("oom-killed");
    expect(ids(diagnoseLog(["[12:00:00 ERROR]: Container was killed because of memory limit"]))).toContain("oom-killed");
    expect(ids(diagnoseLog(["[12:00:00 ERROR]: Java was killed due to out of memory"]))).toContain("oom-killed");
    expect(detectOom(["<init> java.lang.OutOfMemoryError: Java heap space"])).toBe(true);
  });
  it("the console Chat filter and the diagnoser share one chat definition", async () => {
    const { isChatLine } = await import("@/lib/console-filter");
    expect(isChatLine("info", "[12:00:00 INFO]: <Steve> hello")).toBe(true);
    expect(isChatLine("info", "[12:00:00 INFO]: Done (3s)!")).toBe(false);
  });
});

describe("cleanLine host masking", () => {
  it("masks real hosts, keeps mod package names with ambiguous suffixes unless a port follows", () => {
    expect(cleanLine("node-3.internal.example.com")).toBe("[host]");
    expect(cleanLine("at com.foo.bar.io.Thing")).toBe("at com.foo.bar.io.Thing");
    expect(cleanLine("a.b.c.io")).toBe("a.b.c.io");
    expect(cleanLine("connect a.b.c.io:25565")).toBe("connect [host]");
  });
  it("Forge 'is not installed' lines are candidates for the stored crash detail", () => {
    const lines = ["Mod foo requires bar 1.0 or above", "Currently, bar is not installed", ...Array.from({ length: 200 }, () => "[INFO]: filler")];
    expect(buildCrashDetail(lines, null).detail).toMatch(/^\[missing-dependency\] Currently, bar is not installed/);
  });
});

describe("crash doctor: weak signals need a runtime-shaped or ERROR-level line", () => {
  const TYPED = [
    "[12:00:00 INFO]: [Admin] Steve: OOMKilled",
    "[12:00:00 INFO]: Steve whispers: OOMKilled",
    "[12:00:00 INFO]: Steve drowned whilst trying to escape OOMKilled",
    "[12:00:00 INFO]: Named entity Wolf['OOMKilled'/4] died: OOMKilled was slain by Zombie",
    "[12:00:00 INFO]: Container was killed because of memory limit",
    "[12:00:00 INFO]: Steve exited with code 137",
    "[12:00:00 INFO]: Killed",
    "[12:00:00 INFO]: Steve is eula=false",
    "[12:00:00 INFO]: Steve: Address already in use",
    "[12:00:00 INFO]: Skeleton named Could not find level.dat died",
  ];
  it("player-chosen text at INFO level gives no finding", () => {
    for (const l of TYPED) expect(diagnoseLog([l]), l).toEqual([]);
  });
  it("legit runtime, kernel, wrapper and ERROR-level shapes still do", () => {
    const yes: [string, string][] = [
      ["Killed", "oom-killed"],
      ["[ 123.456] Out of memory: Killed process 4123 (java) total-vm:9GB", "oom-killed"],
      ["./start.sh: line 14:    42 Killed   java -Xmx12G -jar server.jar", "oom-killed"],
      ["Container exited with code 137", "oom-killed"],
      ["[panel] Container exited with code 137", "oom-killed"],
      [OOM_KILLED_LINE, "oom-killed"],
      ["[12:00:00] [Server thread/ERROR]: Container was killed due to memory limit", "oom-killed"],
      ["[12:00:00 FATAL]: process exited with code 137", "oom-killed"],
      ["[18:02:47] [ServerMain/INFO]: You need to agree to the EULA in order to run the server.", "eula"],
      ["[12:00:00] [Server thread/ERROR]: **** FAILED TO BIND TO PORT!", "port-in-use"],
      ["java.net.BindException: Address already in use", "port-in-use"],
      ["[12:00:00 ERROR]: Could not find level.dat", "world-missing"],
    ];
    for (const [l, id] of yes) expect(ids(diagnoseLog([l])), l).toContain(id);
  });
});

describe("crash detail: cause buried in a long line, IPv6 brackets", () => {
  it("finds a cause past character 1000 and tags it", () => {
    const line = `[ERROR] ${"x".repeat(1500)} java.lang.OutOfMemoryError: Java heap space`;
    const { detail, best } = buildCrashDetail([line], line);
    expect(best?.id).toBe("oom");
    expect(detail).toMatch(/^\[oom\] /);
    expect(resolveCrash(detail).finding?.id).toBe("oom");
  });
  it("still tags with the cause when no single line can prove it", () => {
    const lines = ["[ERROR] Could not load 'plugins/A.jar' in folder 'plugins'", "Unsupported API version 1.21"];
    const { detail } = buildCrashDetail(lines, "[ERROR] boom");
    expect(detail).toMatch(/^\[[a-z-]+\] /);
  });
  it("masks the brackets around an IPv6 address too", () => {
    expect(cleanLine("[2001:db8::1]:25565")).toBe("[ip]:25565");
  });
});

describe("crash doctor: round-4 spoofing cases", () => {
  it("'lost connection' / 'Disconnecting' reasons are player-controlled in every form", () => {
    for (const l of [
      "[12:00:00 INFO]: com.mojang.authlib.GameProfile@1[id=<null>,name=Steve,properties={},legacy=false] (/1.2.3.4:5) lost connection: Internal Exception: io.netty.handler.codec.DecoderException: java.lang.OutOfMemoryError: Cannot reserve 2097152 bytes of direct buffer memory",
      "[12:00:00 INFO]: Steve (/1.2.3.4:5) lost connection: java.lang.OutOfMemoryError",
      "[12:00:00 INFO]: Disconnecting Steve (/1.2.3.4:5): java.lang.OutOfMemoryError",
    ]) expect(diagnoseLog([l]), l).toEqual([]);
    expect(ids(diagnoseLog(["[12:00:00] [Server thread/ERROR]: java.lang.OutOfMemoryError: Java heap space"]))).toContain("oom");
  });
  it("a bracket tag inside the message can't fake the log level", () => {
    for (const l of ["[12:00:00] [Server thread/INFO]: [ERROR] OOMKilled", "[12:00:00] [Server thread/INFO]: [x] [ERROR] Container exited with code 137"]) {
      expect(diagnoseLog([l]), l).toEqual([]);
    }
    expect(ids(diagnoseLog(["[12:00:00] [Server thread/ERROR]: [x] OOMKilled"]))).toContain("oom-killed");
    expect(ids(diagnoseLog(["12:00:00 [SEVERE] OOMKilled"]))).toContain("oom-killed");
    expect(ids(diagnoseLog(["[20:01:44] [main/ERROR] [net.minecraftforge.Foo/CORE]: OOMKilled"]))).toContain("oom-killed");
  });
  it("only rank-style chat is blanked, not messages that start with Error, Exception or a plugin's Config", () => {
    expect(ids(diagnoseLog(["[12:00:00 INFO]: Error: java.lang.NoClassDefFoundError: a/B"]))).toContain("no-class-def");
    expect(ids(diagnoseLog(["[12:00:00 INFO]: Exception: java.lang.OutOfMemoryError: Java heap space"]))).toContain("oom");
    expect(ids(diagnoseLog(["[12:00:00 ERROR]: [Foo] Config: YAMLException while parsing a block mapping in plugins/Foo/config.yml"]))).toContain("config-invalid");
    expect(diagnoseLog(["[12:00:00 INFO]: [Admin] Steve: OOMKilled"])).toEqual([]);
  });
  it("an INFO plugin self-disable line is diagnosed, the player-typed equivalent is not", () => {
    expect(find(diagnoseLog(["[12:00:00] [Server thread/INFO]: [Foo] Vault not found, Disabling plugin due to missing dependency Vault"]), "missing-dependency")?.title).toContain("Vault");
    expect(diagnoseLog(["[12:00:00] [Server thread/INFO]: <Steve> [Foo] Disabling plugin due to missing dependency Vault"])).toEqual([]);
    expect(diagnoseLog(["[12:00:00] [Server thread/INFO]: Steve whispers: Disabling plugin due to missing dependency Vault"])).toEqual([]);
    expect(diagnoseLog(["[12:00:00] [Server thread/INFO]: Disabling plugin due to missing dependency Vault"])).toEqual([]);
  });
});

describe("crash doctor: EULA on Forge, NeoForge and Fabric layouts", () => {
  const SENTENCE = "You need to agree to the EULA in order to run the server. Go to eula.txt for more info.";
  it("finds the EULA behind a logger tag", () => {
    for (const l of [
      `[12:00:00] [Server thread/INFO] [minecraft/DedicatedServer]: ${SENTENCE}`,
      `[12:00:00] [Server thread/INFO] (Minecraft) ${SENTENCE}`,
      `[12:00:00] [main/INFO] [net.minecraft.server.dedicated.DedicatedServer/]: ${SENTENCE}`,
      `[12:00:00] [Server thread/INFO] [STDOUT]: ${SENTENCE}`,
      `[12:00:00 INFO]: ${SENTENCE}`,
    ]) expect(ids(diagnoseLog([l])), l).toContain("eula");
  });
  it("a plugin self-disable line behind a logger tag still works", () => {
    expect(ids(diagnoseLog(["[12:00:00] [Server thread/INFO] [minecraft/Foo]: [Foo] Disabling plugin due to missing dependency Vault"]))).toContain("missing-dependency");
  });
  it("player-typed versions at INFO still give nothing", () => {
    for (const l of [
      `[12:00:00] [Server thread/INFO]: <Steve> ${SENTENCE}`,
      `[12:00:00] [Server thread/INFO]: Steve whispers: ${SENTENCE}`,
      `[12:00:00] [Server thread/INFO]: [Admin] Steve: ${SENTENCE}`,
      `[12:00:00] [Server thread/INFO] [minecraft/DedicatedServer]: <Steve> ${SENTENCE}`,
    ]) expect(diagnoseLog([l]), l).toEqual([]);
  });
  it("the logger-tag strip stays linear on hostile lines", () => {
    expectLinearInLineLength("logger tags", (n) => `[12:00:00] [Server thread/INFO]${" [a]".repeat(Math.floor((n - 30) / 4))}`, (lines) => void diagnoseLog(lines));
  });
});
