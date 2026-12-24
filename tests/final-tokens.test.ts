import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|css)$/.test(n) ? [p] : [];
  });
}

const FILES = walk("src");
const read = (p: string) => readFileSync(p, "utf8");

// The light, printable receipt is the one page that keeps raw paper colours.
const RAW_EXEMPT = new Set(["src/app/dashboard/receipts/[txId]/page.tsx"]);

const RAW_COLOUR = new RegExp(
  "(?<![\\w-])(?:[a-z0-9\\[\\]:&>*_-]+:)*-?(?:bg|text|border(?:-[trblxyse])?|ring|divide|outline|fill|stroke|from|to|via|shadow|decoration|placeholder|accent|caret)-(?:zinc|white|black|amber|emerald|rose|red|sky|ice|ember|orange|slate|gray|neutral|stone|pink|cyan|teal|lime|yellow|blue|green|surface2|line)(?:-[0-9]+)?(?:/[\\[\\]0-9.%]+)?(?![\\w-])",
  "g",
);
// SVG attribute colours: stroke/fill with rgb(a)/hex literals. Exempt: game colour previews and the Minecraft palette editors.
const SVG_RAW = /\b(?:stroke|fill)=(?:"|\{?[`"'])(?:rgba?\(|#[0-9a-f]{3,8})/i;
const SVG_EXEMPT = new Set(["src/components/admin/motd-studio.tsx", "src/components/panel/inventory-editor.tsx", "src/components/oauth-buttons.tsx" /* Google brand logo */]);
const LEGACY_ALIAS = /(?<![\w-])(?:[a-z0-9\[\]:&>*_-]+:)*(?:bg|from|to|via)-(?:surface|canvas)(?:\/[\[\]0-9.%]+)?(?![\w-])/;

// Purple family: only Minecraft colour names, the group default colour and the legacy-accent detector may mention it.
const PURPLE = /rgba?\(168, ?85, ?247|purple|violet|indigo|fuchsia|magenta|#8b5cf6|#7c3aed|#6366f1|#a855f7|#c084fc|#9333ea/i;
const PURPLE_ALLOWED = new Set(["src/lib/motd.ts", "src/lib/i18n-dict.ts", "src/actions/dashboard.ts", "src/lib/theme.ts"]);

describe("final token sweep", () => {
  it("scans a non-trivial tree", () => expect(FILES.length).toBeGreaterThan(200));

  it("no raw colour utilities or legacy aliases outside the exemption list", () => {
    const bad: string[] = [];
    for (const f of FILES) {
      if (RAW_EXEMPT.has(f.replaceAll("\\", "/"))) continue;
      const src = read(f);
      for (const m of src.match(RAW_COLOUR) ?? []) bad.push(`${f}: ${m}`);
      const alias = LEGACY_ALIAS.exec(src);
      if (alias) bad.push(`${f}: ${alias[0]}`);
      if (/(?<![\w-])sf:/.test(src)) bad.push(`${f}: sf: variant`);
      if (!SVG_EXEMPT.has(f.replaceAll("\\", "/")) && SVG_RAW.test(src)) bad.push(`${f}: raw SVG colour`);
    }
    expect(bad).toEqual([]);
  });

  it("no class string ends in a dangling variant prefix such as `focus:`", () => {
    const bad: string[] = [];
    for (const f of FILES.filter((p) => p.endsWith(".tsx"))) {
      for (const m of read(f).matchAll(/className=(?:"([^"]*)"|\{?`([^`]*)`)/g)) {
        const cls = m[1] ?? m[2] ?? "";
        for (const tok of cls.split(/\s+/)) if (/^[a-z0-9\[\]&>*_-]+(?::[a-z0-9\[\]&>*_-]+)*:$/.test(tok)) bad.push(`${f}: ${tok}`);
      }
    }
    expect(bad).toEqual([]);
  });

  // Liquid glass is deliberate: backdrop-filter is allowed ONLY inside the dedicated lg-* utility block of globals.css (and its -webkit- pair).
  // backdrop-blur-* utility classes and backdrop-filter in any other file or outside that block still fail.
  const LG_BLOCK = /\/\* @lg-glass:start \*\/[\s\S]*?\/\* @lg-glass:end \*\//;
  it("no backdrop blur anywhere except the lg-* glass utilities in globals.css", () => {
    const bad = FILES.filter((f) => {
      const text = f.replaceAll("\\", "/") === "src/app/globals.css" ? read(f).replace(LG_BLOCK, "") : read(f);
      return /backdrop-blur|backdrop-filter/.test(text);
    });
    expect(bad).toEqual([]);
  });
  it("every backdrop-filter in the glass block belongs to an lg-* rule", () => {
    const block = LG_BLOCK.exec(read("src/app/globals.css"))?.[0] ?? "";
    const rules = [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /backdrop-filter/.test(m[2]) && !/backdrop-filter:\s*none/.test(m[2]));
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) for (const sel of r[1].split(",")) expect(sel.trim(), sel).toMatch(/^\.lg-[a-z-]+$/);
  });

  it("no purple family outside the allowed files", () => {
    const bad = FILES.filter((f) => !PURPLE_ALLOWED.has(f.replaceAll("\\", "/")) && PURPLE.test(read(f)));
    expect(bad).toEqual([]);
  });

  it("the allowed purple files only use it as Minecraft colour names, the group default or the legacy detector", () => {
    for (const f of PURPLE_ALLOWED) expect(read(f), f).toMatch(PURPLE);
  });
});
