import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DICT, translate } from "@/lib/i18n-dict";
import { DEMO_TOOLS } from "@/lib/demo-sim";
import { getNode, initialFs, opensInEditor } from "@/lib/demo-fs";
import { MAX_SEARCH_RESULTS, buildSearchItems, matchScore, matchesFilter, normalizeText, searchItems, type SearchItem } from "@/lib/demo-search";
import { DemoPanel } from "@/components/demo/demo-panel";

const root = path.resolve(__dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

const tabs = (lang: "en" | "ar") => DEMO_TOOLS.map((t) => ({ id: t.id, label: translate(lang, `demo.tab.${t.id}`), keywords: t.keywords }));
const actions = (lang: "en" | "ar") => [
  { action: "reset" as const, label: translate(lang, "demo.search.action.reset"), keywords: "restart clear fresh start over" },
  { action: "doctor" as const, label: translate(lang, "demo.search.action.doctor"), keywords: "crash diagnose fix error log" },
];
const items = (lang: "en" | "ar" = "en") => buildSearchItems(tabs(lang), actions(lang), initialFs());
const labels = (r: SearchItem[]) => r.map((i) => i.label);
const item = (id: string, label: string, kind: SearchItem["kind"] = "tab", keywords = ""): SearchItem => ({ id, kind, label, keywords, hint: "", target: { type: "tab", tab: id } });

describe("normalizeText / matchScore", () => {
  it("ignores case, diacritics, Arabic marks and alef forms", () => {
    expect(normalizeText("  Crème   BRÛLÉE ")).toBe("creme brulee");
    expect(normalizeText("الإضَافَات")).toBe(normalizeText("الاضافات"));
    expect(normalizeText("كــلمة")).toBe("كلمة");
  });
  it("scores exact > prefix > word prefix > substring > none", () => {
    expect(matchScore("plugins", "plugins")).toBe(4);
    expect(matchScore("plug", "plugins")).toBe(3);
    expect(matchScore("pack", "resource pack")).toBe(2);
    expect(matchScore("ack", "resource pack")).toBe(1);
    expect(matchScore("zzz", "plugins")).toBe(0);
    expect(matchScore("", "plugins")).toBe(0);
  });
});

describe("searchItems", () => {
  it("orders exact, prefix, word-prefix and substring matches in that order", () => {
    const list = [item("d", "Backup scheduler"), item("c", "My backups"), item("b", "Backups tool"), item("a", "Backups")];
    expect(labels(searchItems(list, "backups"))).toEqual(["Backups", "Backups tool", "My backups"]);
    expect(labels(searchItems(list, "back"))).toEqual(["Backup scheduler", "Backups tool", "Backups", "My backups"]); // prefix ties keep the input order
    expect(labels(searchItems([item("x", "Alpha beta"), item("y", "Gamma"), item("z", "Zeta alphabet")], "alpha"))).toEqual(["Alpha beta", "Zeta alphabet"]);
    expect(labels(searchItems([item("x", "Xalphax"), item("y", "Alphabet")], "alpha"))).toEqual(["Alphabet", "Xalphax"]);
  });
  it("puts the Plugins tab before the plugins folder for 'plug', and finds tools by keyword", () => {
    const r = searchItems(items(), "plug");
    expect(r[0].id).toBe("tab-plugins");
    expect(r.map((i) => i.id)).toContain("folder-/plugins");
    expect(searchItems(items(), "geyser")[0].id).toBe("tab-bedrock");
    expect(searchItems(items(), "aikar")[0].id).toBe("tab-java");
  });
  it("finds files and folders from the fixture tree, with their folder as the hint", () => {
    const r = searchItems(items(), "server.prop");
    expect(r[0]).toMatchObject({ id: "file-/server.properties", kind: "file", label: "server.properties", hint: "/", target: { type: "path", path: "/server.properties", dir: false } });
    expect(searchItems(items(), "luckperms").map((i) => i.id)).toEqual(["folder-/plugins/LuckPerms", "file-/plugins/LuckPerms/config.yml"]); // the folder first, then what is inside it (path match)
    expect(searchItems(items(), "r.0.0")[0]).toMatchObject({ kind: "file", hint: "/world/region" });
    expect(searchItems(items(), "region").some((i) => i.kind === "folder")).toBe(true);
  });
  it("matches a folder path as a weak substring", () => {
    const ids = searchItems(items(), "plugins/luck").map((i) => i.id);
    expect(ids).toContain("file-/plugins/LuckPerms/config.yml");
  });
  it("is diacritic and case insensitive", () => {
    expect(searchItems(items(), "PLÛGINS")[0].id).toBe("tab-plugins");
  });
  it("searches the Arabic labels when they are the labels", () => {
    expect(searchItems(items("ar"), "الاضافات")[0].id).toBe("tab-plugins");
    expect(searchItems(items("ar"), "الإضافات")[0].id).toBe("tab-plugins");
    expect(searchItems(items("ar"), "الملفات")[0].id).toBe("tab-files");
    expect(searchItems(items("ar"), "اعادة")[0].id).toBe("action-reset");
  });
  it("offers the demo actions", () => {
    expect(searchItems(items(), "reset demo")[0]).toMatchObject({ id: "action-reset", target: { type: "action", action: "reset" } });
    expect(searchItems(items(), "crash doctor")[0]).toMatchObject({ id: "action-doctor", target: { type: "action", action: "doctor" } });
  });
  it("returns at most 8 results by default and honours a custom cap", () => {
    expect(MAX_SEARCH_RESULTS).toBe(8);
    expect(searchItems(items(), "e").length).toBe(8);
    expect(searchItems(items(), "e", 3)).toHaveLength(3);
  });
  it("lists every tab in rail order for an empty or blank query, and nothing else", () => {
    for (const q of ["", "   "]) expect(searchItems(items(), q).map((i) => i.id)).toEqual(DEMO_TOOLS.map((t) => `tab-${t.id}`));
  });
  it("returns nothing for a query that matches nothing", () => {
    expect(searchItems(items(), "qqqzzz")).toEqual([]);
  });
  it("is stable: ties keep the item order, equal inputs give equal outputs, and the input is not mutated", () => {
    const list = [item("a", "Same"), item("b", "Same"), item("c", "Same")];
    const copy = [...list];
    expect(searchItems(list, "same").map((i) => i.id)).toEqual(["a", "b", "c"]);
    expect(list).toEqual(copy);
    expect(searchItems(items(), "con")).toEqual(searchItems(items(), "con"));
  });
  it("builds items sorted by path regardless of the order of the tree", () => {
    const fs = initialFs();
    const a = buildSearchItems([], [], fs).map((i) => i.id);
    const b = buildSearchItems([], [], [...fs].reverse()).map((i) => i.id);
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(a.length);
  });
});

describe("opensInEditor", () => {
  it("is true only for editable, unmanaged files", () => {
    const fs = initialFs();
    expect(opensInEditor(getNode(fs, "/server.properties")!)).toBe(true);
    expect(opensInEditor(getNode(fs, "/server.jar")!)).toBe(false);
    expect(opensInEditor(getNode(fs, "/config")!)).toBe(false);
    expect(opensInEditor({ ...getNode(fs, "/eula.txt")!, managed: true })).toBe(false);
  });
});

describe("matchesFilter (file manager)", () => {
  it("matches any part of the name, ignoring case and diacritics; an empty filter keeps everything", () => {
    expect(matchesFilter("LuckPerms", "luck")).toBe(true);
    expect(matchesFilter("LuckPerms", "PERMS")).toBe(true);
    expect(matchesFilter("LuckPerms", "xyz")).toBe(false);
    expect(matchesFilter("café.yml", "cafe")).toBe(true);
    expect(matchesFilter("anything", "")).toBe(true);
    expect(matchesFilter("anything", "   ")).toBe(true);
  });
});

describe("demo search sources", () => {
  it("the pure module uses no clock, random source, storage or fetch", () => {
    expect(read("src/lib/demo-search.ts")).not.toMatch(/Date\.now|new Date\(|Math\.random|localStorage|sessionStorage|indexedDB|document\.cookie|\bfetch\(/);
  });
  it("registers Ctrl/Cmd+K once, removes it on unmount, skips other open dialogs and only prevents default on the demo", () => {
    const src = read("src/components/demo/demo-search.tsx");
    expect(src.match(/addEventListener\("keydown"/g)).toHaveLength(1);
    expect(src.match(/removeEventListener\("keydown"/g)).toHaveLength(1);
    expect(src).toMatch(/useEffect\(\(\) => \{\s*const onKey[\s\S]*?\}, \[\]\)/);
    expect(src).toMatch(/e\.ctrlKey \|\| e\.metaKey/);
    expect(src).toContain('[role="dialog"][aria-modal="true"]');
  });
  it("the palette is a labelled combobox with a listbox, aria-activedescendant and the arrow / Home / End / Enter keys", () => {
    const src = read("src/components/demo/demo-search.tsx");
    for (const needle of ['role="combobox"', 'role="listbox"', 'role="option"', "aria-activedescendant", "aria-controls", "aria-expanded={results.length > 0}", "e.ctrlKey || e.metaKey) && e.key === \"Home\"", "aria-label={tr(\"demo.search.label\")}", '"ArrowDown"', '"ArrowUp"', "Home", "End", '"Enter"', 'data-testid="demo-search-input"', "data-testid={`demo-search-result-${r.id}`}"]) expect(src, needle).toContain(needle);
    expect(src).toMatch(/<Modal open=\{open\} onClose=\{onClose\}/); // Escape and focus restore come from the shared Modal
  });
  it("the hamburger is hidden at lg, announces its state and opens a Modal sheet whose content only exists while open", () => {
    const menu = read("src/components/demo/demo-menu.tsx");
    for (const needle of ["lg:hidden", "aria-expanded={open}", "aria-controls={open ? \"demo-menu-drawer\" : undefined}", "aria-label={tr(\"demo.menu.open\")}", 'data-testid="demo-menu-button"', 'data-testid="demo-menu-drawer"', "h-11 w-11", "<Modal"]) expect(menu, needle).toContain(needle);
    const html = renderToStaticMarkup(createElement(DemoPanel, {}));
    expect(html).toMatch(/<button[^>]*data-testid="demo-menu-button"/);
    expect(html).toMatch(/<button[^>]*class="[^"]*lg:hidden[^"]*"[^>]*data-testid="demo-menu-button"|<button[^>]*data-testid="demo-menu-button"[^>]*class="[^"]*lg:hidden/);
    expect(html).not.toContain('data-testid="demo-menu-drawer"'); // closed: nothing mounted, so no duplicate data-demo-tab / ids
    expect(html).not.toContain('data-testid="demo-search"');
    expect(html.match(/data-demo-tab="console"/g)).toHaveLength(2); // rail + phone strip only
    expect(html).toContain('data-testid="demo-search-open"');
    expect(html).toContain('data-testid="demo-search-open-m"');
    expect(html).toContain("Search (Ctrl+K)");
  });
  it("DemoPanel keeps exactly one useState; the palette and menu state live in Sim and the chrome", () => {
    const panel = read("src/components/demo/demo-panel.tsx");
    expect(panel.slice(panel.indexOf("export function DemoPanel")).match(/useState\(/g)).toHaveLength(1);
    expect(panel).toContain("<DemoSearch");
    expect(read("src/components/demo/demo-menu.tsx")).toMatch(/useState\(false\)/);
  });
  it("the file filter is labelled, keeps the '..' row and clears when the folder changes", () => {
    const fm = read("src/components/demo/demo-file-manager.tsx");
    for (const needle of ['data-testid="demo-fm-filter"', 'data-testid="demo-fm-filter-clear"', 'aria-label={tr("demo.fm.filter")}', 'aria-label={tr("demo.fm.filter.clear")}', "demo-fm-filter-empty", 'data-testid="demo-fm-up"']) expect(fm, needle).toContain(needle);
    expect(fm).toMatch(/const go = \(d: string\) => \{\s*setDir\(d\);\s*setFilter\(""\);/);
  });
  it("every new demo.menu / demo.search / demo.fm.filter key has EN and real Arabic with the same placeholders", () => {
    const keys = Object.keys(DICT).filter((k) => /^demo\.(menu|search)\./.test(k) || k.startsWith("demo.fm.filter"));
    expect(keys.length).toBeGreaterThanOrEqual(19);
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const k of keys) {
      expect(DICT[k].en.trim(), k).not.toBe("");
      expect(DICT[k].ar, k).not.toBe(DICT[k].en);
      expect(DICT[k].ar, k).toMatch(/[\u0600-\u06FF]/);
      expect(vars(DICT[k].ar), k).toBe(vars(DICT[k].en));
    }
  });
});
