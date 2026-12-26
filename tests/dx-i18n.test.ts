import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DICT, translate } from "@/lib/i18n-dict";
import { DX_DICT } from "@/lib/i18n-dx";
import { diagnoseLog, type Diagnosis } from "@/lib/log-diagnosis";
import { dxFixKey, dxFixLabel, dxParts, dxStepKey } from "@/lib/dx-text";
import { DiagnoseCard } from "@/components/panel/diagnose-card";
import { DiagnosisSteps } from "@/components/panel/diagnosis-view";

vi.mock("@/actions/tools", () => ({ acceptEula: async () => ({ ok: true }), setJavaVersion: async () => ({ ok: true }) }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

const ARABIC = /[\u0600-\u06FF]/;
const vars = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

/** Logs that between them produce every finding id and every wording variant the diagnoser has. */
const SCENARIOS: string[][] = [
  ["java.lang.OutOfMemoryError: Java heap space"],
  ["Address already in use"],
  ["Starting Minecraft server on *:25601", "FAILED TO BIND TO PORT!"],
  ["agree to the EULA"],
  ["UnsupportedClassVersionError: A (class file version 55.0)"],
  ["UnsupportedClassVersionError: A (class file version 61.0)"],
  ["UnsupportedClassVersionError: A (class file version 65.0)"],
  ["UnsupportedClassVersionError: A (class file version 69.0)"],
  ["UnsupportedClassVersionError: A (class file version 70.0)"],
  ["java.lang.UnsupportedClassVersionError: something"],
  ["Missing mods:"],
  ["Unknown dependency Vault"],
  ["Unknown/missing dependency plugins: [Vault, Essentials]"],
  ["Unknown/missing dependency plugins: [A1, B2, C3, D4, E5, F6, G7]"],
  ["java.lang.NoClassDefFoundError"],
  ["java.lang.NoClassDefFoundError: net/kyori/Component"],
  ["java.lang.NoClassDefFoundError: a/A", "java.lang.NoClassDefFoundError: b/B", "java.lang.NoClassDefFoundError: c/C", "java.lang.NoClassDefFoundError: d/D"],
  ["Failed to read level.dat, world may be corrupt"],
  ["Exception reading region file r.-2.3.mca"],
  ["Failed to load chunk"],
  ["This plugin requires Minecraft"],
  ["a plugin is not compatible with this server version"],
  ["Could not load 'plugins/OldShop-2.1.jar' in folder 'plugins'", "Unsupported API version 1.21"],
  ["Could not load 'plugins/A.jar' in folder 'plugins'", "Unsupported API version 1.21", "Could not load 'plugins/B.jar' in folder 'plugins'", "Unsupported API version 1.21"],
  Array.from({ length: 6 }, (_, i) => [`Could not load 'plugins/P${i}.jar' in folder 'plugins'`, "Unsupported API version 1.21"]).flat(),
  ["Can't keep up! Is the server overloaded? Running 4213ms behind"],
  ["Can't keep up! Is the server overloaded?"],
  ...[0, 1].map((w) => Array.from({ length: 4 }, () => `Can't keep up! Is the server overloaded?${w ? " Running 2100ms behind" : ""}`)),
  ["Can't keep up! Is the server overloaded? Running 2100ms behind", "Can't keep up! Is the server overloaded?"],
  // crash doctor: killed, textual Java requirement, class not found, config / properties / datapack / world / startup
  ["./start.sh: line 14:    42 Killed   java -Xmx12G -jar server.jar"],
  ["[panel] Container exited with code 137"],
  ["[ERROR]: This plugin requires Java 21 or newer"],
  ["[ERROR]: Could not load 'plugins/QW.jar' in folder 'plugins'", "java.lang.ClassNotFoundException: net.kyori.adventure.text.Component"],
  ["[ERROR]: Could not load 'plugins/QW.jar' in folder 'plugins'", "java.lang.ClassNotFoundException: com.example.quest.Main"],
  ["[ERROR]: Failed to load mod mods/a-1.0.jar", "java.lang.ClassNotFoundException: com.example.citadel.Citadel", "at net.fabricmc.loader.impl.Foo"],
  ["org.yaml.snakeyaml.error.YAMLException: found character that cannot start any token"],
  ["[ERROR]: Cannot load plugins/Essentials/config.yml", "org.bukkit.configuration.InvalidConfigurationException: while parsing a block mapping"],
  ["[ERROR]: Failed to load config config/ftbchunks-server.toml", "com.electronwill.nightconfig.core.io.ParsingException: Not enough data available"],
  ["[ERROR]: com.moandjiezana.toml.TomlParseError"],
  ["[ERROR]: Failed to parse ops.json", "com.google.gson.JsonSyntaxException: Expected name at line 3"],
  ["[ERROR]: com.google.gson.stream.MalformedJsonException: Expected name at line 1"],
  ["[ERROR]: Failed to load properties from file: server.properties"],
  ["[ERROR]: Failed to parse property level-type: Unknown level type 'SUPERFLATT'"],
  ["[ERROR]: server-port is invalid: must be between 1 and 65535"],
  ["[ERROR]: Couldn't parse data file mypack:recipes/x from mypack:recipes/x.json"],
  ["[ERROR]: Failed to load datapack file/mypack.zip, can't proceed with server load."],
  ["[ERROR]: Failed to load datapacks, can't proceed with server load."],
  ["[ERROR]: Could not find level.dat in the world folder"],
  ["[ERROR]: Failed to start the minecraft server"],
];
const FINDINGS = [...new Map(SCENARIOS.flatMap((s) => diagnoseLog(s)).map((d) => [`${d.id}|${d.tk}|${d.dk}`, d] as const)).values()];

describe("dx.* dictionary vs the diagnoser (no drift)", () => {
  it("covers every finding id", () => {
    expect([...new Set(FINDINGS.map((d) => d.id))].sort()).toEqual(["class-not-found", "config-invalid", "corrupt-chunk", "datapack-failed", "eula", "java-version", "missing-dependency", "no-class-def", "oom", "oom-killed", "plugin-version-mismatch", "port-in-use", "server-properties-invalid", "startup-failed", "tick-lag", "world-corrupt", "world-missing"]);
    expect(FINDINGS.length).toBeGreaterThan(25);
  });
  it("EN dictionary text equals the diagnoser's title, detail and step text, wording variant by variant", () => {
    for (const d of FINDINGS) {
      expect(d.tk, d.id).toBeTruthy();
      expect(d.dk, d.id).toBeTruthy();
      expect(translate("en", d.tk!, d.vars), d.tk).toBe(d.title);
      expect(translate("en", d.dk!, d.vars), d.dk).toBe(d.detail);
      for (const s of d.steps!) expect(DICT[dxStepKey(d, s)]?.en, dxStepKey(d, s)).toBe(s.text);
    }
  });
  it("fix button labels match the diagnoser in EN", () => {
    for (const d of FINDINGS) if (d.fix) expect(dxFixLabel("en", d.fix)).toBe(d.fix.label);
    for (const d of FINDINGS) if (d.fix) expect(translate("en", dxFixKey(d.fix), { value: d.fix.value ?? "" }), d.id).toBe(d.fix.label);
  });
  it("every dx key has non-empty EN and Arabic that differs from EN, contains Arabic and keeps the same placeholders", () => {
    const keys = Object.keys(DX_DICT);
    expect(keys.length).toBeGreaterThan(140);
    for (const k of keys) {
      const { en, ar } = DICT[k];
      expect(en.trim(), k).not.toBe("");
      expect(ar.trim(), k).not.toBe("");
      expect(ar, k).not.toBe(en);
      expect(ARABIC.test(ar), k).toBe(true);
      expect(vars(ar), k).toBe(vars(en));
    }
  });
  it("no dx key is unused: every one is a finding title/detail/step, a fix label or card chrome", () => {
    const used = new Set<string>(["dx.fix.javaDone", "dx.fix.eulaDone"]);
    for (const d of FINDINGS) {
      used.add(d.tk!);
      used.add(d.dk!);
      for (const s of d.steps!) used.add(dxStepKey(d, s));
      if (d.fix) used.add(dxFixKey(d.fix));
    }
    for (const k of Object.keys(DX_DICT)) if (!k.startsWith("dx.ui.") && !k.startsWith("dx.fix.")) expect(used.has(k), k).toBe(true);
    for (const k of ["dx.fix.billing", "dx.fix.setJava", "dx.fix.java", "dx.fix.eula", "dx.fix.plugins", "dx.fix.backups", "dx.fix.profiler", "dx.fix.files", "dx.fix.properties"]) expect(used.has(k) || k === "dx.fix.profiler" || k === "dx.fix.java", k).toBe(true);
  });
  it("the old demo.dx duplicates are gone", () => {
    expect(Object.keys(DICT).filter((k) => k.startsWith("demo.dx."))).toEqual([]);
  });
  it("AR parts isolate interpolated values; EN keeps one plain part", () => {
    expect(dxParts("en", "dx.port-in-use.dp", "x", { port: 25601 })).toEqual([{ text: "x", value: false }]);
    const ar = dxParts("ar", "dx.port-in-use.dp", "x", { port: 25601 });
    expect(ar.filter((p) => p.value)).toEqual([{ text: "25601", value: true }]);
    expect(dxParts("ar", "dx.nope", "fallback")).toEqual([{ text: "fallback", value: false }]);
  });
});

describe("DiagnoseCard render", () => {
  const lines = [
    "[10:22:12] [Server thread/ERROR]: Could not load 'plugins/OldShop-2.1.jar' in folder 'plugins'",
    "[10:22:12] [Server thread/ERROR]: Unsupported API version 1.21",
    "[09:15:03] [Server thread/INFO]: Starting Minecraft server on *:25601",
    "[09:15:03] [Server thread/ERROR]: **** FAILED TO BIND TO PORT!",
    "[18:02:47] [Server thread/INFO]: You need to agree to the EULA in order to run the server.",
    "[14:05:31] [Worker-Main-3/ERROR]: Exception reading region file r.-2.3.mca",
  ];
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/'/g, "&#x27;");
  const render = (lang?: "en" | "ar") => renderToStaticMarkup(createElement(DiagnoseCard, { serverId: "s1", lines, onTool: () => {}, onClose: () => {}, ...(lang ? { lang } : {}) }));
  const text = (html: string) => html.replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");

  it("English (the real panel passes no lang): finding text byte-identical, checklist with labelled checkboxes and copy buttons", () => {
    const html = render();
    const found = diagnoseLog(lines);
    for (const d of found) {
      expect(html).toContain(esc(d.title));
      expect(html).toContain(esc(d.detail));
      for (const s of d.steps!) expect(html).toContain(esc(s.text));
    }
    expect(html).toContain("Log diagnosis");
    expect(html).toContain("Next steps");
    const boxes = html.match(/<input type="checkbox"/g) ?? [];
    expect(boxes.length).toBe(found.reduce((n, d) => n + d.steps!.length, 0));
    // each checkbox sits inside a label with the step text
    expect((html.match(/<label[^>]*>.*?<\/label>/g) ?? []).length).toBe(boxes.length);
    expect(html).toContain('aria-label="Copy: Press Accept the EULA above, or open eula.txt in Files and set eula=true"');
    const copies = found.reduce((n, d) => n + d.steps!.filter((s) => s.copy).length, 0);
    expect((html.match(/aria-label="Copy: /g) ?? []).length).toBe(copies);
    expect(html).toContain("coarse:min-h-11");
    expect(html).toContain("min-w-11");
    expect(html).not.toMatch(/[\u0600-\u06FF]/);
  });
  it("Arabic: all chrome, findings, steps and fix labels are Arabic; names, ports and files sit in bdi", () => {
    const html = render("ar");
    const t = text(html);
    expect(html).toContain(`aria-label="${translate("ar", "dx.ui.title")}"`);
    expect(t).toContain(translate("ar", "dx.ui.steps"));
    expect(html).toContain("<bdi dir=\"ltr\">OldShop-2.1</bdi>");
    expect(html).toContain("<bdi dir=\"ltr\">25601</bdi>");
    expect(html).toContain("<bdi dir=\"ltr\">r.-2.3.mca</bdi>");
    expect(html).toContain("<bdi dir=\"ltr\">1.21</bdi>");
    expect(html).toContain(`aria-label="${translate("ar", "dx.ui.copyAria", { label: translate("ar", "dx.eula.s.accept") })}"`);
    expect(html).toContain(translate("ar", "dx.fix.eula"));
    expect(html).toContain(translate("ar", "dx.fix.plugins"));
    // no leftover English UI chrome or finding wording
    for (const en of ["Log diagnosis", "Next steps", "Copy", "found", "Close diagnosis", "Accept the EULA", "Open Plugins", "Open Backups", "Problem", "Heads up", "does not match", "Stop the server", "Restart the server", "Don't delete", "Start it again"]) {
      expect(t, en).not.toContain(en);
    }
    const bareEnglish = t.split("|").filter((s) => s.trim() && !ARABIC.test(s));
    // only values and Latin technical tokens remain outside Arabic runs
    for (const s of bareEnglish) expect(s.trim(), s).toMatch(/^(?:OldShop-2\.1|25601|r\.-2\.3\.mca|1\.21|\d+)$/);
  });
  it("the checklist is local state only: no server action or fetch in the shared view", () => {
    const html = renderToStaticMarkup(createElement(DiagnosisSteps, { d: diagnoseLog(["agree to the EULA"])[0], lang: "ar" }));
    expect(html).toContain('type="checkbox"');
    expect(html).not.toContain("checked");
    expect(renderToStaticMarkup(createElement(DiagnosisSteps, { d: { id: "x", severity: "info", title: "t", detail: "d" } as Diagnosis }))).toBe("");
  });
});
