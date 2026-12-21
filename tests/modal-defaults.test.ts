import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { cn } from "@/lib/utils";
import { MODAL_BACKDROP_CLASS, MODAL_PANEL_CLASS } from "@/components/ui/primitives";

// Modal builds its classes as cn(DEFAULT, override); this exercises the real exported defaults (primitives is not mocked here).
describe("Modal default classes", () => {
  it("defaults keep the glass backdrop and sheet", () => {
    expect(MODAL_BACKDROP_CLASS).toContain("glass-backdrop");
    expect(MODAL_PANEL_CLASS).toContain("glass-sheet");
  });
  it("no override yields exactly the default strings", () => {
    expect(cn(MODAL_BACKDROP_CLASS, undefined)).toBe(MODAL_BACKDROP_CLASS);
    expect(cn(MODAL_PANEL_CLASS, "max-w-lg", undefined)).toBe(`${MODAL_PANEL_CLASS} max-w-lg`);
  });
  it("overrides are merged after the defaults", () => {
    const b = cn(MODAL_BACKDROP_CLASS, "topup-backdrop");
    const p = cn(MODAL_PANEL_CLASS, "max-w-lg", "topup-panel");
    expect(b.startsWith(MODAL_BACKDROP_CLASS)).toBe(true);
    expect(b.endsWith("topup-backdrop")).toBe(true);
    expect(p.startsWith(MODAL_PANEL_CLASS)).toBe(true);
    expect(p.endsWith("topup-panel")).toBe(true);
  });
});

describe("Modal override props are used only by the top-up modal", () => {
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []));
  it("backdropClassName= and panelClassName= appear only in wallet/topup-modal.tsx", () => {
    const root = join(__dirname, "..");
    const files = walk(join(root, "src")).filter((f) => relative(root, f).split(sep).join("/") !== "src/components/ui/primitives.tsx");
    expect(files.length).toBeGreaterThan(20);
    const matches = files.filter((f) => /\b(backdropClassName|panelClassName)=/.test(readFileSync(f, "utf8"))).map((f) => relative(root, f).split(sep).join("/"));
    expect(matches).toEqual(["src/components/wallet/topup-modal.tsx"]);
  });
});
