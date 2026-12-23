import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOTS = ["src/components/admin", "src/app/admin"];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|css)$/.test(n) ? [p] : [];
  });
}

const RAW = /(?<![\w-])(?:[a-z-]+:)*!?(?:text|bg|border|divide|decoration|outline|ring)-(?:zinc|white|black|amber|emerald|red|sky|indigo|purple|ice|ember)(?![\w-]*[a-z]-)/;
const RAW_ANY = /(?:text|bg|border|divide|decoration|outline|ring)-(?:zinc|white|black|amber|emerald|red|sky|indigo|purple|ice|ember)\b/;
const SF = /\bsf:/;
const HEX = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![\w-])/;

// Documented exemptions (hex literals that are data or print CSS, not theme colours):
//  - appearance-builder.tsx: preset colour swatch pairs offered to the admin as data
//  - reports/monthly/page.tsx: print stylesheet forcing black on white for paper output
//  - "#104" in user-manager / wallet-credit-card: ticket-number placeholder text, not a colour
const HEX_EXEMPT = new Set([
  "src/components/admin/appearance-builder.tsx",
  "src/app/admin/reports/monthly/page.tsx",
]);

const files = ROOTS.flatMap(walk);

describe("admin surfaces use design tokens only", () => {
  it("scans files", () => expect(files.length).toBeGreaterThan(30));

  it("has no raw colour classes", () => {
    const bad = files.flatMap((f) => readFileSync(f, "utf8").split("\n").map((l, i) => (RAW_ANY.test(l) || RAW.test(l) ? `${f}:${i + 1}` : "")).filter(Boolean));
    expect(bad).toEqual([]);
  });

  it("has no sf: variants", () => {
    const bad = files.filter((f) => SF.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });

  it("has no hex literals outside documented exemptions", () => {
    const bad = files.filter((f) => !HEX_EXEMPT.has(f) && readFileSync(f, "utf8").split("\n").some((l) => HEX.test(l.replace(/#104\b/g, ""))));
    expect(bad).toEqual([]);
  });

  it("has no blur or heavy shadows", () => {
    const bad = files.filter((f) => /backdrop-blur|shadow-(?:xl|2xl|lg)/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
});
