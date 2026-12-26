import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeSearch, normalizeText, splitHighlight } from "@/lib/search-normalize";
import { fuzzyScore, rankItems, type PaletteItem } from "@/lib/command-search";
import { paletteKeyAction, stepIndex } from "@/lib/palette-keys";
import {
  MAX_PANEL_RECENTS,
  PANEL_RECENT_KEY,
  buildSections,
  limitServers,
  MAX_SERVER_ENTRIES,
  needsConfirm,
  parseToolRecents,
  powerActionsFor,
  powerEntries,
  pushToolRecent,
  rankEntries,
  serverEntries,
  stepConfirm,
  toolEntries,
  TOOL_KEYWORDS_AR,
  type PaletteEntry,
} from "@/components/panel/palette-model";
import { TOOLS, TOOL_IDS, toolLabel } from "@/components/panel/tools";
import { APP_PANEL_DICT } from "@/lib/i18n-app-panel";
import { APP_SHELL_DICT } from "@/lib/i18n-app-shell";
import { APP_PANEL_TOOLS_DICT } from "@/lib/i18n-app-panel-tools";
import { translate } from "@/lib/i18n-dict";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const labels = { tool: (d: { id: string }) => d.id, power: (a: string) => a };

describe("search normalization", () => {
  it("folds alef / hamza forms, teh marbuta, diacritics, tatweel and Arabic-Indic digits", () => {
    expect(normalizeSearch("أحمد")).toBe(normalizeSearch("احمد"));
    expect(normalizeSearch("إدارة")).toBe(normalizeSearch("اداره"));
    expect(normalizeSearch("مؤمن")).toBe(normalizeSearch("مومن"));
    expect(normalizeSearch("شئون")).toBe(normalizeSearch("شيون"));
    expect(normalizeSearch("الجَدْوَلَة")).toBe(normalizeSearch("الجدوله"));
    expect(normalizeSearch("كـــونسول")).toBe("كونسول");
    expect(normalizeSearch("سيرفر ٣")).toBe("سيرفر 3");
    expect(normalizeSearch("۱۲")).toBe("12");
    expect(normalizeSearch("  Café  ")).toBe("cafe");
  });
  it("keeps the demo normalizer unchanged (teh marbuta is left as typed there)", () => {
    expect(normalizeText("ة")).toBe("ة");
    expect(normalizeText("أ")).toBe("ا");
  });
  it("fuzzyScore is diacritic, alef and digit insensitive", () => {
    expect(fuzzyScore("احمد", "أحمد")).toBe(100);
    expect(fuzzyScore("٣", "server 3")).toBeGreaterThan(0);
    expect(fuzzyScore("نسخه", "النسخة")).toBeGreaterThan(0);
    expect(fuzzyScore("zzz", "console")).toBe(0);
  });
  it("rankItems still ranks exact over prefix over substring", () => {
    const items: PaletteItem[] = [
      { id: "a", kind: "page", label: "My wallet", href: "/a" },
      { id: "b", kind: "page", label: "Wallet", href: "/b" },
      { id: "c", kind: "page", label: "Wallets and more", href: "/c" },
    ];
    expect(rankItems(items, "wallet").map((x) => x.id)).toEqual(["b", "c", "a"]);
  });
});

describe("highlight splitting", () => {
  const joined = (p: { text: string }[]) => p.map((x) => x.text).join("");
  it("marks a contiguous hit and keeps the original text", () => {
    const parts = splitHighlight("Player Manager", "man");
    expect(parts).toEqual([{ text: "Player ", match: false }, { text: "Man", match: true }, { text: "ager", match: false }]);
  });
  it("falls back to an in-order subsequence", () => {
    const parts = splitHighlight("Console", "cnl");
    expect(joined(parts)).toBe("Console");
    expect(parts.filter((p) => p.match).map((p) => p.text).join("")).toBe("Cnl");
  });
  it("maps through Arabic normalization back to the original characters", () => {
    const parts = splitHighlight("أدوات الجَدولة", "الجدوله");
    expect(joined(parts)).toBe("أدوات الجَدولة");
    expect(parts.find((p) => p.match)?.text).toBe("الجَدولة");
  });
  it("never splits a surrogate pair", () => {
    for (const [text, q] of [["a😀b😀c", "😀😀"], ["a😀b", "😀"], ["x😀y", "xy"]] as const) {
      const parts = splitHighlight(text, q);
      expect(joined(parts)).toBe(text);
      for (const p of parts) expect(p.text.isWellFormed()).toBe(true);
    }
    expect(splitHighlight("a😀b", "😀")).toEqual([{ text: "a", match: false }, { text: "😀", match: true }, { text: "b", match: false }]);
  });
  it("returns plain text for no hit or an empty query, and never interprets markup", () => {
    expect(splitHighlight("Console", "zzz")).toEqual([{ text: "Console", match: false }]);
    expect(splitHighlight("Console", "  ")).toEqual([{ text: "Console", match: false }]);
    expect(splitHighlight("", "a")).toEqual([]);
    const evil = splitHighlight("<img src=x onerror=alert(1)>", "img");
    expect(joined(evil)).toBe("<img src=x onerror=alert(1)>");
  });
});

describe("palette keys", () => {
  it("maps keys and ignores IME composition", () => {
    expect(paletteKeyAction({ key: "ArrowDown" }, true)).toBe("next");
    expect(paletteKeyAction({ key: "ArrowUp" }, true)).toBe("prev");
    expect(paletteKeyAction({ key: "Enter" }, true)).toBe("select");
    expect(paletteKeyAction({ key: "Enter", isComposing: true }, true)).toBeNull();
    expect(paletteKeyAction({ key: "a" }, true)).toBeNull();
  });
  it("a held Enter and the Safari IME-commit Enter (keyCode 229) never select", () => {
    expect(paletteKeyAction({ key: "Enter", repeat: true }, true)).toBeNull();
    expect(paletteKeyAction({ key: "Enter", keyCode: 229 }, true)).toBeNull();
    expect(paletteKeyAction({ key: "ArrowDown", keyCode: 229 }, true)).toBeNull();
    expect(paletteKeyAction({ key: "Enter", repeat: false, keyCode: 13 }, true)).toBe("select");
    expect(paletteKeyAction({ key: "ArrowDown", repeat: true }, true)).toBe("next");
  });
  it("Home / End jump only when the query is empty or with Ctrl, so the caret still moves while typing", () => {
    expect(paletteKeyAction({ key: "Home" }, false)).toBe("first");
    expect(paletteKeyAction({ key: "End" }, false)).toBe("last");
    expect(paletteKeyAction({ key: "Home" }, true)).toBeNull();
    expect(paletteKeyAction({ key: "End", ctrlKey: true }, true)).toBe("last");
  });
  it("steps with wrap-around", () => {
    expect(stepIndex("next", 2, 3)).toBe(0);
    expect(stepIndex("prev", 0, 3)).toBe(2);
    expect(stepIndex("first", 2, 3)).toBe(0);
    expect(stepIndex("last", 0, 3)).toBe(2);
    expect(stepIndex("next", 0, 0)).toBe(-1);
  });
});

describe("panel palette model", () => {
  const toolRows = toolEntries(TOOLS, labels as never);
  const ids = (q: string) => rankEntries(toolRows, q).map((e) => e.id);
  it("matches English keywords and Arabic aliases", () => {
    expect(ids("logs")).toContain("console");
    expect(ids("whitelist")).toContain("players");
    expect(ids("كونسول")[0]).toBe("console");
    expect(ids("ملفات")).toContain("files");
    expect(ids("نسخ احتياطي")).toContain("backups");
    expect(ids("اضافات")).toContain("plugins");
    expect(ids("الجدوله")).toContain("schedules");
    expect(ids("جدولة")).toContain("schedules");
  });
  it("ranks a label prefix first and drops non-matches", () => {
    expect(ids("back")[0]).toBe("backups");
    expect(ids("qqqqq")).toEqual([]);
    expect(ids("")).toHaveLength(TOOLS.length);
  });
  it("finds the Resources tool by English and Arabic words, and ranks its own name first", () => {
    for (const q of ["graphs", "cpu", "memory", "ذاكرة", "موارد", "رسوم", "معالج", "تخزين"]) expect(ids(q), q).toContain("resources");
    expect(ids("resour")[0]).toBe("resources");
    expect(ids("graphs")[0]).toBe("resources");
  });
  it("has Arabic aliases for every tool", () => {
    for (const id of TOOL_IDS) expect(TOOL_KEYWORDS_AR[id].trim(), id).not.toBe("");
  });
  it("power actions depend on permission and status, and never include kill", () => {
    expect(powerActionsFor("RUNNING", false)).toEqual([]);
    expect(powerActionsFor("STOPPED", false)).toEqual([]);
    expect(powerActionsFor("RUNNING", true)).toEqual(["restart", "stop"]);
    expect(powerActionsFor("STOPPED", true)).toEqual(["start"]);
    expect(powerActionsFor("CRASHED", true)).toEqual(["start"]);
    for (const s of ["STARTING", "STOPPING", "INSTALLING", "SUSPENDED"]) expect(powerActionsFor(s, true), s).toEqual([]);
    for (const s of ["RUNNING", "STOPPED", "CRASHED"]) expect(powerActionsFor(s, true)).not.toContain("kill" as never);
    expect(powerEntries("RUNNING", true, labels as never).map((e) => e.key)).toEqual(["power:restart", "power:stop"]);
    expect(powerEntries("RUNNING", false, labels as never)).toEqual([]);
  });
  it("action keywords include Arabic aliases", () => {
    const rows = powerEntries("RUNNING", true, { tool: () => "", power: (a: string) => (a === "stop" ? "Stop server" : "Restart server") } as never);
    expect(rankEntries(rows, "ايقاف").map((e) => e.id)).toEqual(["stop"]);
    expect(rankEntries(rows, "reboot").map((e) => e.id)).toEqual(["restart"]);
  });
  it("stop and restart need a second activation; start runs at once", () => {
    expect(needsConfirm("start")).toBe(false);
    expect(needsConfirm("stop")).toBe(true);
    expect(needsConfirm("restart")).toBe(true);
    expect(stepConfirm(null, { key: "power:start", id: "start" })).toEqual({ run: true, pending: null });
    const first = stepConfirm(null, { key: "power:stop", id: "stop" });
    expect(first).toEqual({ run: false, pending: "power:stop" });
    expect(stepConfirm(first.pending, { key: "power:stop", id: "stop" })).toEqual({ run: true, pending: null });
    // confirming one action never confirms another
    expect(stepConfirm("power:stop", { key: "power:restart", id: "restart" })).toEqual({ run: false, pending: "power:restart" });
  });
  it("lists other servers only, capped without a query and searchable with one", () => {
    const servers = Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, name: i === 7 ? "Skyblock" : `Server ${i}`, status: "RUNNING" }));
    const rows = serverEntries(servers, "s0", (s) => s);
    expect(rows.map((r) => r.id)).not.toContain("s0");
    expect(limitServers(rows, "")).toHaveLength(MAX_SERVER_ENTRIES);
    expect(rankEntries(limitServers(rows, "sky"), "sky").map((r) => r.id)).toEqual(["s7"]);
  });
  it("groups in fixed order, hides recents while searching, and drops empty groups", () => {
    const rows = [...toolRows, ...powerEntries("RUNNING", true, labels as never), ...serverEntries([{ id: "x", name: "Other", status: "STOPPED" }], "me", (s) => s)];
    const recent = [{ ...toolRows[0], group: "recent" as const, key: "recent:console" }] as PaletteEntry[];
    expect(buildSections(rows, "", recent).map((s) => s.group)).toEqual(["recent", "tools", "actions", "servers"]);
    expect(buildSections(rows, "oth", recent).map((s) => s.group)).toEqual(["servers"]);
    expect(buildSections(toolRows, "", []).map((s) => s.group)).toEqual(["tools"]);
  });
  it("recents are tool ids only, newest first, de-duplicated and capped at five", () => {
    let list: (typeof TOOL_IDS)[number][] = [];
    for (const id of ["console", "files", "backups", "players", "java", "motd", "files"] as const) list = pushToolRecent(list, id);
    expect(list).toEqual(["files", "motd", "java", "players", "backups"]);
    expect(list).toHaveLength(MAX_PANEL_RECENTS);
    expect(parseToolRecents(JSON.stringify(["console", "nope", 4, "console", "files"]), TOOL_IDS)).toEqual(["console", "files"]);
    expect(parseToolRecents("not json", TOOL_IDS)).toEqual([]);
    expect(parseToolRecents('{"a":1}', TOOL_IDS)).toEqual([]);
    expect(parseToolRecents(null, TOOL_IDS)).toEqual([]);
    expect(parseToolRecents(JSON.stringify(["console", ...Array(500).fill("x")]), TOOL_IDS)).toEqual([]);
    expect(parseToolRecents(JSON.stringify([...Array(60).fill("x"), "console"]), TOOL_IDS)).toEqual([]);
    expect(PANEL_RECENT_KEY).not.toBe("cmdk:recent:v1");
  });
});

describe("ARIA wiring (source assertions)", () => {
  for (const [name, file, prefix] of [["panel", "src/components/panel/command-palette.tsx", "panel."], ["global", "src/components/global-chrome.tsx", ""]] as const) {
    it(`${name} palette is a combobox + listbox with live count, roving descendant and Escape`, () => {
      const src = read(file);
      expect(src).toContain('role="combobox"');
      expect(src).toContain("aria-expanded=");
      expect(src).toContain("aria-controls=");
      expect(src).toContain("aria-activedescendant=");
      expect(src).toContain('aria-autocomplete="list"');
      expect(src).toMatch(/aria-label=\{t\("(panel\.palette\.search|palette\.search)"\)\}/);
      expect(src).toContain('role="listbox"');
      expect(src).toMatch(/\{!flat\.length && <p[^\n]*\n\s*<div id=/);
      expect(src).toContain('role="option"');
      expect(src).toContain("aria-selected=");
      expect(src).toContain('role="status" aria-live="polite"');
      expect(src).toContain(`${prefix}palette.count`);
      expect(src).toContain("useFocusTrap(");
      expect(src).toContain("useRestorePaletteFocus(");
      expect(src).toContain("paletteKeyAction(");
      expect(src).toContain("HighlightText");
      expect(src).toContain("max-sm:hidden");
      expect(src).toContain("safe-area-inset");
      expect(src).toContain("dvh");
    });
  }
  it("panel palette shows hints, confirm state, locked announce and no kill", () => {
    const src = read("src/components/panel/command-palette.tsx");
    for (const k of ["panel.palette.hint.nav", "panel.palette.hint.select", "panel.palette.hint.close", "panel.palette.confirm", "panel.palette.locked"]) expect(src).toContain(k);
    expect(src).not.toMatch(/"kill"/);
    expect(src).toContain("serverPower(serverId, entry.id)");
  });
  it("highlight uses a <mark> with accent tokens and only text nodes", () => {
    const src = read("src/components/ui/highlight-text.tsx");
    expect(src).toContain("<mark");
    expect(src).toContain("bg-accent-muted");
    expect(src).not.toContain("dangerouslySetInnerHTML");
  });
  it("mobile gets a 44px search button in the panel header, wired to the palette", () => {
    const header = read("src/components/panel/header.tsx");
    expect(header).toMatch(/data-palette-trigger[^>]*h-11 w-11[^>]*lg:hidden/);
    expect(read("src/components/panel/server-panel.tsx")).toMatch(/onSearch=\{\(\) => \{[\s\S]*?setPaletteOpen\(true\)/);
  });
});

describe("palette i18n", () => {
  const keys = Object.keys({ ...APP_PANEL_DICT, ...APP_SHELL_DICT }).filter((k) => k.startsWith("panel.palette.") || k.startsWith("palette."));
  it("every palette key has English and Arabic", () => {
    const all = { ...APP_PANEL_DICT, ...APP_SHELL_DICT } as Record<string, { en: string; ar: string }>;
    expect(keys.length).toBeGreaterThan(20);
    for (const k of keys) {
      expect(all[k].en.trim(), k).not.toBe("");
      expect(all[k].ar.trim(), k).not.toBe("");
    }
  });
  it("result counts exist for every plural category in both languages", () => {
    for (const base of ["panel.palette.count", "palette.count"]) {
      for (const c of ["one", "two", "few", "many"]) expect(translate("ar", `${base}.${c}`, { n: 5 })).toMatch(/[\u0600-\u06FF]/);
      expect(translate("en", `${base}.many`, { n: 5 })).toBe("5 results");
      expect(translate("en", `${base}.one`, { n: 1 })).toBe("1 result");
    }
  });
  it("every tool label and palette action label resolves in Arabic", () => {
    for (const d of TOOLS) expect(toolLabel((k) => translate("ar", k), d)).toMatch(/[\u0600-\u06FF\w]/);
    for (const a of ["start", "stop", "restart"]) expect(translate("ar", `panel.palette.action.${a}`)).toMatch(/[\u0600-\u06FF]/);
  });
  it("add-on card strings are localized, no hard-coded English left", () => {
    const src = read("src/components/panel/addon-cards.tsx");
    expect(src).not.toContain("Built for this server's software");
    expect(src).not.toContain(">Latest for ");
    expect(src).not.toContain("Loading versions…</option>");
    for (const k of ["builtFor", "latestFor", "loadingVersions", "versionOf"]) {
      const e = (APP_PANEL_TOOLS_DICT as Record<string, { en: string; ar: string }>)[`panel.tools.addons.${k}`];
      expect(e?.en).toBeTruthy();
      expect(e?.ar).toMatch(/[\u0600-\u06FF]/);
    }
    expect(translate("ar", "panel.tools.addons.latestFor", { mcVersion: "1.21" })).toContain("1.21");
  });
});
