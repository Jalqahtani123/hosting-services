import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const dir = path.resolve(__dirname, "../src/components/demo");
const files = readdirSync(dir).filter((f) => f.endsWith(".tsx"));
const src = (f: string) => readFileSync(path.join(dir, f), "utf8");

describe("the demo uses only Obsidian & Sandstone tokens, like the real panel", () => {
  it("has no raw palette colours, hex literals or legacy surface names", () => {
    for (const f of files) {
      // the shared nether converter keeps its documented sf: (storefront) amber variants
      const code = f === "nether-converter.tsx" ? src(f).replace(/sf:\S+/g, "") : src(f);
      expect(code, f).not.toMatch(/\b(text|bg|border|divide|decoration|outline|ring)-(zinc|white|black|amber|emerald|red|sky|indigo|purple|ice|ember)\b/);
      expect(code, f).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
      expect(code, f).not.toMatch(/(?<![\w-])bg-(surface|canvas)\b|surface2/);
    }
  });
  it("pins the real rail's gold start-edge bar and 44px coarse targets", () => {
    for (const f of ["demo-chrome.tsx", "demo-menu.tsx"]) {
      const s = src(f);
      expect(s, f).toContain("before:start-0");
      expect(s, f).toContain("before:w-[3px]");
      expect(s, f).toContain("before:bg-accent-primary");
    }
    expect(src("demo-chrome.tsx")).toContain("coarse:min-h-11");
  });
  it("pins the console well, and keeps the decorative dot out of the contrast lift", () => {
    expect(src("demo-panel.tsx")).toContain("bg-bg-inset");
    expect(src("demo-chrome.tsx")).toContain('data-contrast="keep"');
  });
  it("issues no network calls or server actions (zero non-GET guarantee)", () => {
    for (const f of files) expect(src(f), f).not.toMatch(/\bfetch\(|@\/actions|["']use server["']|XMLHttpRequest|sendBeacon/);
  });
});
