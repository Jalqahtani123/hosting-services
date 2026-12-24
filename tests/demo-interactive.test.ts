import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DICT, translate } from "@/lib/i18n-dict";
import { DEMO_ADDONS, DEMO_PACKS, DEMO_TAB_IDS, LEGACY_TAB_ALIASES, crashTransition, fixTransition, smartRestartPreview, previewPackFile, diagnoseDemoCrash, type DemoState, type PackReason, DEFAULT_DEMO_MOTD, MOTD_PRESETS, MOTD_MAX, contrastRatio, insertMotdCode, netherCalc, resolveDemoTab, swatchTextColor } from "@/lib/demo-sim";
import { resetDemoFiles } from "@/lib/demo-files";
import { PluginsTab } from "@/components/demo/demo-plugins-tab";
import { COLOR_CODES, parseMotd } from "@/lib/motd";
import type { DemoFileError } from "@/lib/demo-files";
import { formatCoord, netherToOverworld, overworldToNether } from "@/lib/coords";
import { DemoPanel } from "@/components/demo/demo-panel";
import { NetherConverter } from "@/components/demo/nether-converter";
import { PlatformFeatures } from "@/components/storefront/platform-features";

const root = path.resolve(__dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const ARABIC = /[\u0600-\u06FF]/;

describe("/demo?tab= deep link", () => {
  it("accepts every real tool id and falls back to the console otherwise", () => {
    for (const id of DEMO_TAB_IDS) expect(resolveDemoTab(id)).toBe(id);
    expect(resolveDemoTab("plugins")).toBe("plugins");
    for (const bad of [undefined, null, "", "nope", "ADDONS", "__proto__", "constructor", "addons ", "../x", "proxy"]) expect(resolveDemoTab(bad), String(bad)).toBe("console");
    expect(resolveDemoTab(["motd", "mctools"])).toBe("motd");
    expect(resolveDemoTab([])).toBe("console");
  });
  it("keeps the first demo's tab ids working as aliases (the landing page links to /demo?tab=addons)", () => {
    expect(LEGACY_TAB_ALIASES).toEqual({ power: "console", addons: "plugins", packs: "resourcepack", tools: "mctools" });
    expect(resolveDemoTab("power")).toBe("console");
    expect(resolveDemoTab("addons")).toBe("plugins");
    expect(resolveDemoTab("packs")).toBe("resourcepack");
    expect(resolveDemoTab("tools")).toBe("mctools");
    expect(resolveDemoTab("motd")).toBe("motd");
    expect(resolveDemoTab("console")).toBe("console");
    expect(resolveDemoTab(["addons", "motd"])).toBe("plugins");
    for (const target of Object.values(LEGACY_TAB_ALIASES)) expect(DEMO_TAB_IDS).toContain(target);
  });
  it("the page reads searchParams and the lang cookie, validates both, and passes them on", () => {
    const src = read("src/app/demo/page.tsx");
    expect(src).toMatch(/searchParams: Promise</);
    expect(src).toContain("resolveDemoTab(tab)");
    expect(src).toMatch(/get\("lang"\)\?\.value === "ar" \? "ar" : "en"/);
    expect(src).toMatch(/<DemoPanel initialTab=\{[^}]+\} lang=\{lang\} \/>/);
  });
  it("the panel opens on the requested tab, a legacy alias or the console", () => {
    const html = renderToStaticMarkup(createElement(DemoPanel, { initialTab: "motd" }));
    expect(html).toMatch(/id="demo-tab-motd"[^>]*aria-selected="true"/);
    expect(html).toMatch(/id="demo-panel-motd"(?![^>]*hidden)/);
    expect(html).toMatch(/id="demo-panel-console"[^>]*hidden/);
    const def = renderToStaticMarkup(createElement(DemoPanel, {}));
    expect(def).toMatch(/id="demo-tab-console"[^>]*aria-selected="true"/);
    expect(def).toMatch(/id="demo-panel-console"(?![^>]*hidden)/);
  });
});

describe("demo i18n and banner", () => {
  const html = (lang: "en" | "ar") => renderToStaticMarkup(createElement(DemoPanel, { lang }));
  it("every demo.* key has distinct EN and real Arabic copy", () => {
    const keys = Object.keys(DICT).filter((k) => k.startsWith("demo."));
    expect(keys.length).toBeGreaterThan(80);
    for (const k of keys) {
      expect(DICT[k].en.trim(), k).not.toBe("");
      expect(DICT[k].ar, k).not.toBe(DICT[k].en);
      expect(ARABIC.test(DICT[k].ar), k).toBe(true);
    }
  });
  it("keys used by the demo components exist", () => {
    const used = new Set<string>();
    const literal = new Set<string>();
    for (const f of ["src/components/demo/demo-panel.tsx", "src/components/demo/demo-chrome.tsx", "src/components/demo/demo-tabs.tsx", "src/components/demo/demo-plugins-tab.tsx", "src/components/demo/demo-file-manager.tsx", "src/components/demo/demo-readonly-tab.tsx", "src/lib/demo-readonly.ts", "src/components/demo/demo-doctor.tsx", "src/components/demo/demo-chart.tsx", "src/components/demo/demo-move-dialog.tsx", "src/components/demo/nether-converter.tsx", "src/components/storefront/platform-features.tsx"]) {
      for (const m of read(f).matchAll(/\b(?:tr|trv|translate)\((?:lang, )?"(demo\.[\w.-]+)"/g)) used.add(m[1]);
      // keys held in arrays / objects are caught by a plain quoted-literal scan
      for (const m of read(f).matchAll(/"((?:demo|feat|pf)\.[a-z][\w.-]*)"/g)) literal.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(40);
    for (const k of [...used, ...literal]) {
      expect(DICT[k], k).toBeDefined();
      expect(DICT[k].ar.trim(), k).not.toBe("");
    }
    for (const k of ["demo.copy.label", "demo.sandbox.power", "demo.sandbox.toast", "demo.nether.toNether", "demo.nether.toOverworld", "demo.cta.l1", "demo.cta.l2", "demo.cta.l3"]) expect(used.has(k) || literal.has(k), k).toBe(true);
    for (const id of DEMO_TAB_IDS) expect(DICT[`demo.tab.${id}`]).toBeDefined();
    for (const c of COLOR_CODES) expect(DICT[`demo.color.${c.code}`], c.code).toBeDefined();
  });
  it("the banner keeps its test id and states the sandbox note in both languages", () => {
    const en = html("en");
    expect(en).toContain('data-testid="demo-banner"');
    expect(en).toContain("Interactive Demo Mode — Simulated Server (No Account Required)");
    expect(en).toContain("live temporary sandbox");
    expect(en).toContain("This demo server is already running. Sandbox: power controls (Start, Restart, Stop) are switched off in the demo.");
    expect(en).toContain("never saved to a real server");
    const ar = html("ar");
    expect(ar).toContain('data-testid="demo-banner"');
    expect(ar).toContain(translate("ar", "demo.banner.note"));
    expect(ar).toContain(translate("ar", "demo.banner"));
    expect(translate("ar", "demo.banner.note")).toMatch(/مؤقتة/);
  });
  it("Arabic sets rtl and data-lang on the wrapper, English stays ltr; the demo wears the real panel's app scope", () => {
    expect(html("ar")).toMatch(/dir="rtl" lang="ar" data-lang="ar" data-app=""/);
    expect(html("en")).toMatch(/dir="ltr" lang="en" data-lang="en" data-app=""/);
    expect(html("en")).not.toContain("data-storefront");
    expect(read("src/components/demo/demo-panel.tsx")).toContain("<AppScopeProvider>");
  });
  it("Arabic panel renders translated tab labels and files tab", () => {
    const ar = html("ar");
    for (const id of DEMO_TAB_IDS) expect(ar).toContain(translate("ar", `demo.tab.${id}`));
    expect(ar).toContain(translate("ar", "demo.files.title"));
    expect(ar).toContain(translate("ar", "demo.doc.title"));
  });
});

describe("demo panel content", () => {
  const html = renderToStaticMarkup(createElement(DemoPanel, {}));
  it("renders the server files with switches and the temporary-file controls", () => {
    expect(html).toMatch(/role="switch"[^>]*aria-checked="true"[^>]*aria-label="LuckPerms-5\.4\.jar"/);
    expect(html).toMatch(/aria-checked="false"[^>]*aria-label="Geyser-Spigot\.jar\.disabled"/);
    expect(html).toContain("3 of 4 enabled. Changes apply on restart.");
    expect(html).toContain('data-testid="demo-files-add"'); // the file manager's Upload button
    expect(html).toContain('data-testid="demo-files-mock"'); // the Plugins tab's sample file
    expect(html).toMatch(/type="file"[^>]*multiple|multiple[^>]*type="file"/);
    expect(html).toContain("Files stay in your browser and are never uploaded.");
    expect(html).toMatch(/role="alert"[^>]*data-testid="demo-files-error"/);
  });
  it("renders the doctor with the five samples and a log role", () => {
    for (const label of ["Out of memory", "Port busy", "EULA", "Wrong version", "Damaged chunk"]) expect(html).toContain(label);
    const ar = renderToStaticMarkup(createElement(DemoPanel, { lang: "ar" }));
    for (const k of ["demo.doc.tab.plugin", "demo.doc.tab.chunk"]) expect(ar).toContain(translate("ar", k));
    expect(html).toMatch(/role="log"[^>]*aria-label="Sample console log"/);
    expect(html).toContain("Add more RAM");
    expect(html).toContain("OutOfMemoryError");
    expect(html).toContain('data-testid="demo-doctor-result"');
  });
  it("renders accessible colour swatches and the existing console crash button", () => {
    expect(html).toContain('aria-label="Colour code 6 (gold)"');
    expect(html).toContain('aria-label="Colour code f (white)"');
    expect(COLOR_CODES.every((c) => html.includes(`data-testid="demo-motd-colour-${c.code}"`))).toBe(true);
    expect(html).toContain("Simulate crash");
    expect(html.match(/Crash &amp; log doctor/g)).toHaveLength(1); // one doctor card, not two
    expect(html).toContain('data-testid="demo-motd-preview"');
  });
  it("uses the shared converter with the old demo test id", () => {
    expect(html).toContain('data-testid="demo-nether-out"');
    expect(html).toContain("150, -100");
  });
});

describe("MOTD swatch insertion", () => {
  it("inserts at the caret and replaces a selection", () => {
    expect(insertMotdCode("abc", "&6", 1, 1)).toEqual({ value: "a&6bc", caret: 3 });
    expect(insertMotdCode("abc", "&6", 0, 3)).toEqual({ value: "&6", caret: 2 });
    expect(insertMotdCode("abc", "&6", null)).toEqual({ value: "&6abc", caret: 2 });
  });
  it("never exceeds the 60 character cap and never leaves half a code", () => {
    const full = "x".repeat(MOTD_MAX);
    expect(insertMotdCode(full, "&a", 5, 5).value).toBe(full);
    const almost = "x".repeat(MOTD_MAX - 1);
    expect(insertMotdCode(almost, "&a", almost.length, almost.length).value).toBe(almost);
    const fits = "x".repeat(MOTD_MAX - 2);
    expect(insertMotdCode(fits, "&a", fits.length, fits.length).value.length).toBe(MOTD_MAX);
    // replacing a selection frees room
    expect(insertMotdCode(full, "&a", 0, 2).value.length).toBe(MOTD_MAX);
    for (const c of COLOR_CODES) expect(insertMotdCode("", `&${c.code}`, 0).value).toBe(`&${c.code}`);
  });
});

describe("shared Nether converter", () => {
  it("is used by the landing page and by the demo tools tab, with no duplicated maths", () => {
    expect(read("src/components/storefront/platform-features.tsx")).toMatch(/<NetherConverter [^>]*resultTestId="nether-result"/);
    expect(read("src/components/demo/demo-tabs.tsx")).toMatch(/<NetherConverter lang=\{lang\} \/>/);
    for (const f of ["src/components/storefront/platform-features.tsx", "src/components/demo/demo-tabs.tsx"]) {
      expect(read(f), f).not.toMatch(/overworldToNether|netherToOverworld|parseCoord|netherCalc/);
    }
  });
  it("renders the same default result with the test id it is given", () => {
    const landing = renderToStaticMarkup(createElement(NetherConverter, { resultTestId: "nether-result" }));
    expect(landing).toMatch(/data-testid="nether-result"[^>]*>150, -100</);
    expect(renderToStaticMarkup(createElement(NetherConverter, {}))).toMatch(/data-testid="demo-nether-out"[^>]*>150, -100</);
    expect(formatCoord(overworldToNether(1200, -800))).toBe(netherCalc("toNether", "1200", "-800"));
    expect(formatCoord(netherToOverworld(150, -100))).toBe(netherCalc("toOverworld", "150", "-100"));
  });
  it("translates its labels", () => {
    const ar = renderToStaticMarkup(createElement(NetherConverter, { lang: "ar" }));
    expect(ar).toContain(translate("ar", "demo.nether.toNether"));
  });
});

describe("landing page: See Demo call to action", () => {
  const src = read("src/components/storefront/platform-features.tsx");
  it("no longer carries the moved widgets", () => {
    for (const gone of ["PluginToggles", "CrashDoctor", "MotdStudio", "NetherCalc", "diagnoseLog", "parseMotd", "LuckPerms-5.4"]) expect(src).not.toContain(gone);
    for (const gone of ["data-testid=\"doctor-result\"", "motd-demo"]) expect(src).not.toContain(gone);
  });
  it("keeps the converter and the four-item strip", () => {
    const html = renderToStaticMarkup(createElement(PlatformFeatures, {}));
    expect(html).toContain('data-testid="feature-tools"');
    expect(html).toContain('data-testid="nether-result"');
    for (const id of ["files", "subdomain", "backups", "access"]) expect(html).toContain(`data-testid="feature-${id}"`);
    expect(html).not.toContain('data-testid="feature-addons"');
  });
  it("links to /demo?tab=addons with three lines of copy", () => {
    const html = renderToStaticMarkup(createElement(PlatformFeatures, {}));
    expect(html).toMatch(/<a [^>]*href="\/demo\?tab=addons"[^>]*>/);
    expect(html).toContain("See Demo");
    expect(html.match(/data-testid="demo-cta-lines".*?<\/ul>/s)?.[0].match(/<li /g)).toHaveLength(3);
    expect(resolveDemoTab("addons")).toBe("plugins"); // the landing link keeps working through the legacy alias
  });
  it("renders the Arabic call to action", () => {
    const html = renderToStaticMarkup(createElement(PlatformFeatures, { lang: "ar" }));
    for (const k of ["demo.cta.title", "demo.cta.button", "demo.cta.l1", "demo.cta.l2", "demo.cta.l3"]) expect(html).toContain(translate("ar", k));
  });
  it("renders a span, not a link, in the admin appearance preview", () => {
    const html = renderToStaticMarkup(createElement(PlatformFeatures, { preview: true }));
    expect(html).toContain("See Demo");
    expect(html).not.toContain('href="/demo');
    expect(html).not.toContain('data-testid="demo-cta-link"');
    expect(html).toMatch(/<span class="btn-sand[^"]*cursor-default"/);
  });
  it("sections.tsx passes preview through to PlatformFeatures", () => {
    expect(read("src/components/storefront/sections.tsx")).toMatch(/<PlatformFeatures [^>]*preview=\{props\.preview\}/);
  });
});

describe("Reset Demo resets everything", () => {
  const panel = read("src/components/demo/demo-panel.tsx");
  it("remounts the whole simulation through a key", () => {
    expect(panel).toMatch(/<Sim key=\{run\}/);
    expect(panel).toMatch(/setRun\(\(n\) => n \+ 1\)/);
  });
  it("all demo state lives inside the keyed subtree, none in DemoPanel", () => {
    const outer = panel.slice(panel.indexOf("export function DemoPanel"));
    expect(outer.match(/useState\(/g)).toHaveLength(1); // only the run counter
    const sim = panel.slice(panel.indexOf("function Sim("), panel.indexOf("export function DemoPanel"));
    for (const c of ["<PluginsTab", "<DemoFileManager", "<ReadOnlyTab", "<DoctorSection", "<MotdTab", "<ToolsTab", "<PacksTab", "<DemoRail", "<DemoHeader"]) expect(sim).toContain(c);
    for (const f of ["src/components/demo/demo-plugins-tab.tsx", "src/components/demo/demo-file-manager.tsx", "src/components/demo/demo-readonly-tab.tsx", "src/components/demo/demo-doctor.tsx", "src/components/demo/nether-converter.tsx"]) {
      const src = read(f);
      expect(src, f).toMatch(/useState[<(]/);
      expect(src, f).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
    }
  });
});

describe("no power controls: the panel is browse and sandbox only", () => {
  const html = renderToStaticMarkup(createElement(DemoPanel, {}));
  it("Start, Restart and Stop are all disabled, aria-disabled, explained and carry no handler", () => {
    for (const id of ["start", "restart", "stop"]) {
      const btn = html.match(new RegExp(`<button[^>]*data-testid="demo-power-${id}"[^>]*>`))?.[0] ?? "";
      expect(btn, id).toMatch(/\sdisabled(=""|\s|>)/);
      expect(btn, id).toContain('aria-disabled="true"');
      expect(btn, id).toContain('title="This demo server is already running. Sandbox: power controls (Start, Restart, Stop) are switched off in the demo."');
      expect(btn, id).toContain('aria-describedby="demo-power-note"');
    }
    expect(html).toContain('data-testid="demo-power-note"');
    expect(html).not.toMatch(/Force stop/);
  });
  it("the source has no onClick on the power buttons and no power state machine", () => {
    const chrome = read("src/components/demo/demo-chrome.tsx");
    for (const id of ["start", "restart", "stop"]) {
      const tag = chrome.match(new RegExp(`<button[^>]*data-testid="demo-power-${id}"[^>]*>`))?.[0] ?? "";
      expect(tag, id).not.toContain("onClick");
    }
    expect(read("src/components/demo/demo-panel.tsx")).not.toMatch(/\bpower\(|powerTransition|setState\("OFFLINE|"STOPPING"|"RESTARTING"/);
    expect(read("src/components/demo/demo-panel.tsx")).not.toMatch(/serverPower|@\/actions/);
  });
  it("the status stays Running until the crash simulation says otherwise", () => {
    expect(html).toMatch(/data-testid="demo-status">Running</);
    expect(html).not.toMatch(/Server started|Server stopped/);
  });
});

describe("demo files never read or send file contents beyond a small text preview", () => {
  it("the Plugins tab only handles names and sizes", () => {
    const src = read("src/components/demo/demo-plugins-tab.tsx");
    expect(src).not.toMatch(/FileReader|\.text\(\)|arrayBuffer|\.stream\(|FormData|XMLHttpRequest|URL\.createObjectURL|type="file"/);
  });
  it("the file manager reads only small text files, only as plain text, and never as HTML", () => {
    const src = read("src/components/demo/demo-file-manager.tsx");
    expect(src).toContain("name: f.name, size: f.size, text: await readText(f)");
    expect(src).toMatch(/f\.size <= 0 \|\| f\.size > MAX_VIEW_BYTES \|\| !isEditableName\(f\.name\)/);
    expect(src.match(/await f\.text\(\)/g)).toHaveLength(1);
    expect(src).not.toMatch(/FileReader|arrayBuffer|\.stream\(|FormData|XMLHttpRequest|URL\.createObjectURL|dangerouslySetInnerHTML|innerHTML|fetch\(/);
  });
});

describe("guarded files stay untouched by this feature", () => {
  it("top-up code and next.config do not mention the demo", () => {
    for (const f of ["src/actions/topup-requests.ts", "src/components/wallet/bank-topup-card.tsx", "next.config.ts"]) {
      expect(read(f), f).not.toMatch(/demo-files|demo-doctor|nether-converter|resolveDemoTab/);
    }
    expect(read("src/components/wallet/bank-topup-card.tsx")).toContain("border-accent-primary bg-accent-muted text-text-primary");
  });
});

describe("round 2: swatches, banner, files tab, translated strings", () => {
  it("every colour swatch reaches 4.5:1 with its chosen text colour", () => {
    expect(COLOR_CODES).toHaveLength(16);
    for (const c of COLOR_CODES) expect(contrastRatio(c.hex, swatchTextColor(c.hex)), `&${c.code} ${c.hex}`).toBeGreaterThanOrEqual(4.5);
    expect(swatchTextColor("#00AA00")).toBe("#000000");
    expect(swatchTextColor("#00AAAA")).toBe("#000000");
    expect(swatchTextColor("#5555FF")).toBe("#ffffff");
    expect(read("src/components/demo/demo-tabs.tsx")).toContain("swatchTextColor(c.hex)");
  });
  it("the default MOTD text on the preview background is readable", () => {
    for (const seg of parseMotd(DEFAULT_DEMO_MOTD)) {
      if (seg.text.trim()) expect(contrastRatio(seg.color, "#1a1a1a"), seg.text).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("banner is not a live region, holds the sandbox note in EN and AR, and is never sticky (the panel header is the sticky bar)", () => {
    for (const lang of ["en", "ar"] as const) {
      const html = renderToStaticMarkup(createElement(DemoPanel, { lang }));
      const banner = html.match(/<div class="[^"]*"[^>]*data-testid="demo-banner">/)?.[0] ?? "";
      expect(banner, lang).not.toContain("role=");
      expect(banner).not.toMatch(/sticky/);
      const inner = html.slice(html.indexOf('data-testid="demo-banner"'), html.indexOf('data-testid="demo-panel-header"'));
      expect(inner).not.toContain('role="status"');
      expect(inner).toContain(translate(lang, "demo.banner.note").replace(/'/g, "&#x27;"));
    }
  });
  it("the Plugins tab starts with switches true/true/true/false in list order", () => {
    const html = renderToStaticMarkup(createElement(PluginsTab, { lang: "en", files: resetDemoFiles(), setFiles: () => {} }));
    const states = [...html.matchAll(/role="switch" aria-checked="(true|false)"/g)].map((m) => m[1]);
    expect(states).toEqual(resetDemoFiles().map((f) => String(!f.name.endsWith(".disabled"))));
    expect(states).toEqual(["true", "true", "true", "false"]);
  });
  it("EN and AR demo strings use the same {placeholders}", () => {
    const vars = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    for (const [k, v] of Object.entries(DICT)) if (k.startsWith("demo.")) expect(vars(v.ar), k).toBe(vars(v.en));
  });
  it("the Arabic panel has no leftover English UI labels", () => {
    const ar = renderToStaticMarkup(createElement(DemoPanel, { lang: "ar", initialTab: "resourcepack" }));
    const text = ar.replace(/<[^>]*>/g, "|");
    for (const en of ["Start", "Restart", "Stop", "Running", "Players", "Send", "Reset Demo", "Use pack", "Choose file", "Smart Restart", "Simulate crash", "Demo panel tools", "Server", "Management", "Back to site", "Upload", "Name", "Size", "Modified", "Actions", "Disk", "Uptime"]) {
      expect(text, en).not.toMatch(new RegExp(`\\|${en}\\|`));
    }
    expect(ar).not.toMatch(/aria-label="(Console output|Console command|Copy server address)/);
  });
  it("components no longer hard-code the strings that were translated", () => {
    const src = ["demo-panel", "demo-chrome", "demo-tabs", "demo-doctor", "demo-plugins-tab", "demo-file-manager", "demo-readonly-tab"].map((f) => read(`src/components/demo/${f}.tsx`)).join("\n");
    for (const lit of ["Smart Restart preview", "Warn players", "Use pack", "Choose file", "Console output", "Telemetry follows", "Crash Doctor", "min before", "Simulate Crash", "Paper 1.21.4 · Doha", "Sandbox:", "New folder", "Reset files", "Parent folder"]) {
      expect(src, lit).not.toContain(lit);
    }
    expect(src).not.toMatch(/>\s*(Start|Restart|Stop|Send)\s*</);
  });
  it("the live crash simulation lives in the single doctor card", () => {
    const html = renderToStaticMarkup(createElement(DemoPanel, {}));
    expect(html).toContain('data-testid="demo-simulate-crash"');
    const src = read("src/components/demo/demo-doctor.tsx");
    expect(src).toContain('data-testid="demo-fix"');
    expect(src).toContain('data-testid="demo-diagnosis"');
    expect(read("src/components/demo/demo-panel.tsx")).toContain("<DoctorSection lang={lang} live=");
  });
});

describe("round 3: dynamic i18n keys, live crash machine, uppercase suffix", () => {
  const STATES: DemoState[] = ["STARTING", "ONLINE", "CRASHED"];
  const FILE_ERRORS: DemoFileError[] = ["empty", "tooLarge", "tooMany", "tooManyTemp"];
  const REASONS: PackReason[] = ["ok", "notZip", "empty", "tooLarge"];
  const vars = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
  const expectKey = (k: string) => {
    expect(DICT[k], k).toBeDefined();
    expect(DICT[k].ar, k).not.toBe(DICT[k].en);
    expect(ARABIC.test(DICT[k].ar), k).toBe(true);
    expect(vars(DICT[k].ar), k).toBe(vars(DICT[k].en));
  };
  it("every key built at run time exists in EN and AR", () => {
    const keys = [
      ...STATES.map((s) => `demo.status.${s}`),
      ...FILE_ERRORS.map((e) => `demo.files.err.${e}`),
      ...REASONS.map((r) => `demo.pack.${r}`),
      ...DEMO_PACKS.map((p) => `demo.pack.${p.id}.d`),
      ...DEMO_ADDONS.map((a) => `demo.addon.${a.id}.d`),
      ...[...new Set(DEMO_ADDONS.map((a) => a.kind))].map((k) => `demo.kind.${k}`),
      ...["warn", "final", "restart"].map((k) => `demo.rs.step.${k}`),
      ...["l", "o", "n", "m", "r"].map((f) => `demo.fmt.${f}`),
      ...MOTD_PRESETS.map((_, i) => `demo.motd.preset.${i}`),
    ];
    for (const k of keys) expectKey(k);
  });
  it("restart step kinds and pack reasons the code can produce are all covered", () => {
    expect(new Set(smartRestartPreview("04:00", 5)!.map((s) => s.kind))).toEqual(new Set(["warn", "final", "restart"]));
    expect(new Set([previewPackFile({ name: "a.zip", size: 5 }).reason, previewPackFile({ name: "a.rar", size: 5 }).reason, previewPackFile({ name: "a.zip", size: 0 }).reason, previewPackFile({ name: "a.zip", size: 1e12 }).reason])).toEqual(new Set(REASONS));
  });
  it("the live fix label and diagnosis copy match the real diagnoser", () => {
    expect(diagnoseDemoCrash()?.id).toBe("oom");
    expect(DICT["demo.doc.liveFix"].en).toMatch(/view-distance 12 to 8/);
    expect(read("src/lib/demo-sim.ts")).not.toContain("DEMO_FIX_LABEL");
  });
  it("live crash state machine", () => {
    for (const s of STATES) expect(crashTransition(s), s).toBe(s === "ONLINE" ? "CRASHED" : null);
    expect(fixTransition()).toEqual({ during: "STARTING", after: "ONLINE" });
    const panel = read("src/components/demo/demo-panel.tsx");
    expect(panel).toContain("crashTransition(state)");
    expect(panel).toContain("fixTransition()");
    expect(panel).toMatch(/const applyFix = [\s\S]*?setCrashed\(false\)/); // the fix clears the flag
  });
  it("panel has no dead imports left", () => {
    const panel = read("src/components/demo/demo-panel.tsx");
    expect(panel).not.toMatch(/DEMO_FIX_LABEL|diagnoseDemoCrash/);
  });
  it("upper-case .DISABLED files show their real suffix, struck-through base only", () => {
    const src = read("src/components/demo/demo-plugins-tab.tsx");
    expect(src).toContain("splitDisabledName(f)");
    expect(src).toContain("inline-block text-status-pending");
    expect(src).not.toContain('".disabled"');
    expect(read("src/components/demo/demo-panel.tsx")).toContain("setTimeout(fn, TRANSITION_MS)");
    expect(src).toContain("line-through decoration-text-muted/60");
  });
  it("orphaned landing keys are gone, the live ones stay", () => {
    for (const k of ["feat.addons.t", "feat.addons.d", "feat.console.t", "feat.console.d", "feat.motd.t", "feat.motd.d"]) expect(DICT[k], k).toBeUndefined();
    for (const k of ["feat.eyebrow", "feat.tools.t", "feat.tools.d"]) expect(DICT[k], k).toBeDefined();
  });
  it("banner buttons are 44px at every width", () => {
    const banner = read("src/components/demo/demo-panel.tsx").match(/data-testid="demo-banner"[\s\S]*?<Sim /)?.[0] ?? "";
    expect(banner).toContain("min-h-11");
    // globals.css has an unlayered `@media (pointer: coarse) { .btn-sm { min-height: 2.75rem } }` (44px); the banner buttons keep `min-h-11!` as belt-and-braces
    expect(banner.match(/min-h-11!/g)).toHaveLength(2);
    expect(banner).not.toContain("lg:min-h-9");
  });
});

describe("round 4: raw key sweep", () => {
  const text = (html: string) => html.replace(/<[^>]*>/g, "|");
  const RAW = /\b(demo|feat|pf)\.[a-z][\w-]*(\.[\w-]+)+/;
  it("no raw i18n key is visible in any rendered tab or section, EN or AR", () => {
    for (const lang of ["en", "ar"] as const) {
      for (const tab of DEMO_TAB_IDS) expect(text(renderToStaticMarkup(createElement(DemoPanel, { lang, initialTab: tab }))), `${lang}/${tab}`).not.toMatch(RAW);
      expect(text(renderToStaticMarkup(createElement(PlatformFeatures, { lang }))), `landing ${lang}`).not.toMatch(RAW);
      expect(text(renderToStaticMarkup(createElement(NetherConverter, { lang }))), `converter ${lang}`).not.toMatch(RAW);
    }
  });
  it("the sweep would notice a raw key", () => {
    expect(text("<p>demo.files.title</p>")).toMatch(RAW);
  });
});
