import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { TOOLS, toolsFor } from "@/components/panel/tools";
import { TOOL_ICONS } from "@/components/panel/icons";
import { DICT, translate } from "@/lib/i18n-dict";
import { DEMO_SOFTWARE, DEMO_TAB_IDS, DEMO_TOOLS } from "@/lib/demo-sim";
import { READONLY_TABS } from "@/lib/demo-readonly";
import { DemoPanel } from "@/components/demo/demo-panel";

const root = path.resolve(__dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const demoSources = [
  "src/app/demo/page.tsx",
  ...readdirSync(path.join(root, "src/lib")).filter((f) => /^demo-.*\.ts$/.test(f) && f !== "demo-mode.ts").map((f) => `src/lib/${f}`),
  ...readdirSync(path.join(root, "src/components/demo")).map((f) => `src/components/demo/${f}`),
];

describe("the demo panel mirrors the real panel's tool list", () => {
  const real = toolsFor("PAPER");
  it("every real tool of a Paper server has a demo tab, in the same order, and nothing else", () => {
    expect(DEMO_SOFTWARE).toBe("PAPER");
    expect(DEMO_TAB_IDS).toEqual(real.map((t) => t.id));
    expect(DEMO_TAB_IDS).toHaveLength(20);
    expect(DEMO_TAB_IDS).not.toContain("proxy"); // proxy-only tool
    for (const t of TOOLS) if (t.id !== "proxy") expect(DEMO_TAB_IDS, t.id).toContain(t.id);
  });
  it("groups and their order match (SERVER first, then MANAGEMENT)", () => {
    expect(DEMO_TOOLS.map((t) => t.group)).toEqual(real.map((t) => t.group));
    const groups = [...new Set(DEMO_TOOLS.map((t) => t.group))];
    expect(groups).toEqual(["SERVER", "MANAGEMENT"]);
  });
  it("English labels are the real labels, and every label has an Arabic translation", () => {
    for (const t of real) {
      expect(translate("en", `demo.tab.${t.id}`), t.id).toBe(t.label);
      expect(DICT[`demo.tab.${t.id}`].ar, t.id).toMatch(/[\u0600-\u06FF]/);
      expect(DICT[`demo.d.${t.id}`].ar, t.id).toMatch(/[\u0600-\u06FF]/);
    }
    for (const g of ["SERVER", "MANAGEMENT"]) expect(translate("en", `demo.group.${g}`).toUpperCase()).toBe(g);
  });
  it("icons are the real panel's icons", () => {
    for (const t of DEMO_TOOLS) expect(TOOL_ICONS[t.icon], t.id).toBeDefined();
    const chrome = read("src/components/demo/demo-chrome.tsx");
    expect(chrome).toContain('from "@/components/panel/icons"');
    expect(chrome).toContain("DEMO_TOOLS.filter((t) => t.group === group)");
    expect(chrome).not.toMatch(/Terminal|GitBranch|SlidersHorizontal/); // no private icon table
  });
  it("the rail and the phone strip render every tab with the tablist semantics, plus a panel for each", () => {
    for (const lang of ["en", "ar"] as const) {
      const html = renderToStaticMarkup(createElement(DemoPanel, { lang }));
      expect(html.match(/role="tablist"/g)?.length, lang).toBeGreaterThanOrEqual(2);
      for (const id of DEMO_TAB_IDS) {
        expect(html, `${lang} rail ${id}`).toMatch(new RegExp(`role="tab" id="demo-tab-${id}"[^>]*aria-controls="demo-panel-${id}"`));
        expect(html, `${lang} strip ${id}`).toMatch(new RegExp(`role="tab" id="demo-tab-m-${id}"[^>]*aria-controls="demo-panel-${id}"`));
        expect(html, `${lang} panel ${id}`).toMatch(new RegExp(`id="demo-panel-${id}" role="tabpanel" aria-labelledby="demo-tab-${id}"`));
        expect(html).toContain(translate(lang, `demo.tab.${id}`).replace(/&/g, "&amp;"));
      }
      expect(html.indexOf(translate(lang, "demo.group.SERVER"))).toBeLessThan(html.indexOf(translate(lang, "demo.group.MANAGEMENT")));
      expect(html).toContain('data-testid="rail-tab-files"'); // same test ids as the real rail and strip
      expect(html).toContain('data-testid="tool-tab-files"');
    }
  });
  it("exactly one tab is selected and it is the one asked for", () => {
    const html = renderToStaticMarkup(createElement(DemoPanel, { initialTab: "backups" }));
    expect(html.match(/id="demo-tab-(?:m-)?[a-z]+"[^>]*aria-selected="true"/g)).toHaveLength(2); // rail button + strip pill of the same tab
    expect(html).toMatch(/id="demo-tab-backups"[^>]*aria-selected="true"/);
    expect(html).toMatch(/id="demo-tab-m-backups"[^>]*aria-selected="true"/);
  });
  it("every tab that is not simulated in depth has a read-only fixture", () => {
    const own = new Set(["console", "files", "plugins", "resourcepack", "motd", "mctools"]);
    for (const id of DEMO_TAB_IDS) expect(Boolean(READONLY_TABS[id]), id).toBe(!own.has(id));
    for (const id of DEMO_TAB_IDS) {
      const html = renderToStaticMarkup(createElement(DemoPanel, { initialTab: id }));
      expect(html, id).toMatch(new RegExp(`id="demo-panel-${id}"(?![^>]*hidden)[^>]*>[\\s\\S]*?<h2`));
    }
  });
});

describe("the demo never reaches a real server", () => {
  it("reuses only pure real modules and never an action-bound panel component", () => {
    const banned = /@\/components\/panel\/(left-rail|header|server-panel|tool-tabs|crumbs|server-crumbs)|@\/components\/server\/(file-manager|file-|addon)|sign-out-button|@\/components\/dashboard|use-action|@\/lib\/action["']/;
    for (const f of demoSources) {
      const imports = read(f).match(/^\s*(?:import|export)[^;]*?from\s+["'][^"']+["']/gm) ?? [];
      for (const line of imports) expect(line, f).not.toMatch(banned);
    }
    for (const f of demoSources.filter((x) => x.includes("components/demo"))) {
      expect(read(f), f).not.toMatch(/serverPower|\buseAction\b|@\/actions|\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|document\.cookie/);
    }
  });
  it("no demo source reads the clock or a random source, or writes anywhere", () => {
    for (const f of demoSources) expect(read(f), f).not.toMatch(/Date\.now|new Date\(|Math\.random|localStorage|sessionStorage|indexedDB|document\.cookie|\bfetch\(/);
  });
  it("the fixtures hold no real-looking address, secret or token", () => {
    const fixtures = [read("src/lib/demo-readonly.ts"), read("src/lib/demo-fs.ts")].join("\n");
    for (const ip of fixtures.match(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g) ?? []) expect(ip, ip).toMatch(/^203\.0\.113\./);
    expect(fixtures).not.toMatch(/password\s*[:=]|secret\s*[:=]|api[-_]?key|token\s*[:=]|BEGIN [A-Z ]*KEY|@[a-z0-9-]+\.(com|net|org)/i);
    expect(fixtures).not.toMatch(/rcon\.password|forwarding-secret/i);
  });
  it("every disabled action explains itself (aria-disabled plus the sandbox title)", () => {
    const ro = read("src/components/demo/demo-readonly-tab.tsx");
    expect(ro).toContain('aria-disabled="true" title={tr("demo.sandbox.toast")} onClick={sandbox}');
    const fm = read("src/components/demo/demo-file-manager.tsx");
    expect(fm).toContain('title={tr("demo.fm.noDownload")}');
    expect(fm).toContain('title={tr("demo.fm.noSnapshot")}');
    const html = renderToStaticMarkup(createElement(DemoPanel, { initialTab: "backups" }));
    for (const label of ["Restore", "Create backup"]) expect(html).toMatch(new RegExp(`aria-disabled="true"[^>]*title="Sandbox: not available in the demo\\."[^>]*>${label}<`));
  });
});

describe("round 2 regressions", () => {
  it("useFocusTrap does not re-run (and steal focus) when only the onClose identity changes", () => {
    const src = read("src/components/ui/primitives.tsx");
    const fn = src.slice(src.indexOf("function useFocusTrap"), src.indexOf("export const MODAL_BACKDROP_CLASS"));
    expect(fn).toContain("const closeRef = useRef(onClose)");
    expect(fn).toMatch(/useEffect\(\(\) => \{\s*closeRef\.current = onClose;\s*\}\);/); // assigned in an effect declared before the trap effect, not during render
    expect(fn.indexOf("closeRef.current = onClose")).toBeLessThan(fn.indexOf("if (!open) return;"));
    expect(fn).toContain("closeRef.current();");
    expect(fn).toMatch(/\}, \[open, box\]\);/);
    expect(fn).not.toMatch(/\[[^\]]*onClose[^\]]*\]\);/);
  });
  it("the file manager is memoised and gives its modals stable close callbacks", () => {
    const src = read("src/components/demo/demo-file-manager.tsx");
    expect(src).toContain("export const DemoFileManager = memo(DemoFileManagerImpl)");
    expect(src).toContain("const closeEditor = useCallback(");
    expect(src).toContain("const closeDialog = useCallback(");
    expect(src).not.toMatch(/onClose=\{\(\) =>/);
    // dialogs and the editor must not feed the drop zone with events that bubble out of their portals
    expect(src).toContain("if (dialog || editor)");
  });
  it("select-all and the delete count ignore managed plugin jars, and table headers have a scope", () => {
    const src = read("src/components/demo/demo-file-manager.tsx");
    expect(src).toContain("const selectable = entries.filter((e) => !e.managed && !e.locked)");
    expect(src).toContain("selectable.map((e) => e.path)");
    expect(src).toContain("disabled={selectable.length === 0}");
    for (const f of ["src/components/demo/demo-file-manager.tsx", "src/components/demo/demo-readonly-tab.tsx"]) expect(read(f).match(/<th(?![a-z])(?! scope="col")/g) ?? [], f).toEqual([]);
  });
  it("uses the real panel's status wording and neutral accents", () => {
    expect(translate("en", "demo.status.ONLINE")).toBe("Running");
    const html = renderToStaticMarkup(createElement(DemoPanel, {}));
    expect(html).toContain('data-testid="demo-status">Running<');
    for (const f of readdirSync(path.join(root, "src/components/demo")).filter((n) => n !== "nether-converter.tsx")) {
      expect(read(`src/components/demo/${f}`), f).not.toMatch(/indigo|\bsf:/);
    }
  });
  it("the disabled plugin name is readable (secondary text with a line-through)", () => {
    expect(read("src/components/demo/demo-plugins-tab.tsx")).toContain('"text-text-secondary line-through decoration-text-muted/60"');
  });
  it("the billing and summary fixtures match the Pro starter plan", async () => {
    const { DEMO_PLANS } = await import("@/lib/demo-mode");
    const { BILLING_PLAN, READONLY_TABS } = await import("@/lib/demo-readonly");
    const { DEMO_RAM_MB, DEMO_MAX_PLAYERS } = await import("@/lib/demo-sim");
    const pro = DEMO_PLANS.find((p) => p.slug === "demo-pro")!;
    expect(BILLING_PLAN.label).toBe(`${pro.name} ${pro.ramGb} GB`);
    expect(BILLING_PLAN.price).toBe(`${pro.price / 100} QAR`);
    expect(DEMO_RAM_MB).toBe(pro.ramGb * 1024);
    expect(DEMO_MAX_PLAYERS).toBe(pro.maxPlayers);
    expect(JSON.stringify(READONLY_TABS.java)).toContain(`${pro.ramGb} GB`);
    expect(read("src/components/demo/demo-chrome.tsx")).toContain(`${pro.storageGb} * 1024`);
  });
  it("dead i18n keys are gone and the Arabic nits are fixed", () => {
    for (const k of ["demo.ro.offline", "demo.ro.act.uploadWorld", "demo.ro.bedrock.hint"]) expect(DICT[k], k).toBeUndefined();
    expect(DICT["dx.oom.d"].ar).not.toContain("الشنكات");
    expect(DICT["demo.ro.prop.cmdblock"].ar).toBe("كتل الأوامر");
    expect(DICT["demo.ro.sec.users"].ar).toBe("من لديهم صلاحية الوصول");
  });
  it("pasting past the cap shows the too-large message instead of truncating silently", () => {
    expect(read("src/components/demo/demo-file-manager.tsx")).toContain('v.length > MAX_EDIT_CHARS ? tr("demo.fm.err.editTooLarge")');
  });

  it("file manager moves: row drags carry a custom type, never reach the upload path, and a dialog is the keyboard/touch path", () => {
    const src = read("src/components/demo/demo-file-manager.tsx");
    expect(src).toContain('const ROW_DRAG = "application/x-demo-fm-paths"');
    // internal drags are answered before the upload zone looks at the event, in both directions
    expect(src.indexOf("isRowDrag(e.dataTransfer)) {")).toBeGreaterThan(-1);
    expect(src.indexOf("isRowDrag(e.dataTransfer)) {")).toBeLessThan(src.indexOf("if (!hasFiles(e.dataTransfer)) return;"));
    expect(src.match(/addFiles\(/g)).toHaveLength(2); // the OS drop handler and the file input only
    expect(src).toContain("draggable={!guarded(e)}");
    expect(src).toContain('data-testid="demo-fm-move-selected"');
    expect(src).toContain("moveNodes(fsRef.current, paths, dest, { reserved })");
    expect(src).not.toMatch(/aria-grabbed/);
    expect(src).not.toMatch(/dropCls[^\n]*indigo|ring-indigo/);
  });
  it("the move picker is a labelled radio list with logical indentation", () => {
    const src = read("src/components/demo/demo-move-dialog.tsx");
    expect(src).toContain('role="radiogroup"');
    expect(src).toContain('type="radio"');
    expect(src).toContain("paddingInlineStart");
    expect(src).not.toMatch(/paddingLeft|marginLeft/);
  });
});
