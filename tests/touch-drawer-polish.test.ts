import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const prim = read("src/components/ui/primitives.tsx");
const panel = read("src/components/panel/server-panel.tsx");
const plan = read("src/components/admin/plan-formula.tsx");
const board = read("src/components/admin/server-board.tsx");
const users = read("src/components/admin/user-manager.tsx");
const css = read("src/app/globals.css");

describe("coarse-pointer 44px targets", () => {
  it("Modal/Drawer close, CopyButton and Toggle grow on touch only", () => {
    expect(prim.match(/coarse:h-11 coarse:w-11/g)?.length).toBe(2);
    expect(prim).toContain("coarse:min-h-11 rounded-lg border border-border-strong");
    expect(prim).toMatch(/glass-switch touch-target relative h-6 w-11/);
  });
  it("other controls use coarse:min-h-11 or touch-target", () => {
    expect(read("src/components/wallet/bank-topup-card.tsx")).toContain("min-h-10 coarse:min-h-11");
    expect(read("src/components/dashboard/dashboard-board.tsx")).toContain("min-h-9 coarse:min-h-11");
    expect(read("src/components/dashboard/dashboard-board.tsx")).toMatch(/coarse:min-h-11 coarse:min-w-11[^"]*"[^>]*aria-label=\{t\("dash.board.renameGroup"\)\}/);
    expect(read("src/app/dashboard/(main)/wallet/page.tsx")).toContain("coarse:min-h-11");
    expect(read("src/components/admin/wallet-credit-card.tsx").match(/min-h-10 coarse:min-h-11/g)?.length).toBe(2);
    expect(read("src/components/admin/port-map.tsx")).toContain("coarse:min-h-11 text-start");
    expect(read("src/components/panel/left-rail.tsx")).toContain("touch-target absolute end-2 top-2");
    expect(plan).toContain('touch-target relative rounded p-1.5 text-text-secondary hover:text-status-offline" aria-label="Remove chip"');
    expect(plan).toContain("touch-target relative ms-auto");
    expect(board).toContain("touch-target relative rounded p-0.5");
    expect(board.match(/<label className="inline-flex items-center justify-center coarse:min-h-11 coarse:min-w-11"><input type="checkbox"/g)?.length).toBe(2);
  });
  it("RAM tick shortcut buttons are not enlarged", () => {
    const ram = read("src/components/order/ram-picker.tsx");
    expect(ram).toContain("tabIndex={-1}");
    expect(ram).not.toMatch(/tabIndex=\{-1\}[^>]*(coarse:|touch-target)/);
  });
});

describe("server panel mobile drawer", () => {
  it("is a modal dialog with the shared focus trap (Escape, focus in, Tab trap, focus restore)", () => {
    expect(prim).toContain("export function useFocusTrap(");
    expect(panel).toContain("useFocusTrap(railOpen, railBox, () => setRailOpen(false));");
    expect(panel).toMatch(/onSearch=\{\(\) => \{\s*setRailOpen\(false\);\s*setPaletteOpen\(true\);/);
    expect(panel).toMatch(/e\.preventDefault\(\);\s*setRailOpen\(false\);\s*setPaletteOpen\(true\);/);
    expect(panel).toContain('ref={railBox} role="dialog" aria-modal="true" aria-label={t("panel.menu")}');
  });
});

describe("plan order-mode cards", () => {
  it("selected card is accent-coloured with an indicator and keeps radio semantics", () => {
    expect(plan).toContain('"border-accent-primary bg-accent-muted"');
    expect(plan).toContain("mode-indicator-");
    expect(plan).toContain('role="radio"');
    expect(plan).toContain("aria-checked={cfg.packageMode === m}");
  });
});

describe("scroll offset and admin tables", () => {
  it("html scroll-padding clears the h-14 header", () => {
    expect(css).toMatch(/html \{[^}]*scroll-padding-top: 4rem/);
  });
  it("server and user tables have an end-edge cue, no fixed heights, and a shrinking search", () => {
    expect(css).toContain("@utility table-scroll-cue");
    expect(board).toContain("table-scroll-sticky table-scroll-cue");
    expect(users).toContain("table-scroll-sticky table-scroll-cue");
    expect(board).toContain("min-w-40 flex-1 basis-full sm:basis-auto sm:min-w-56");
    expect(users).toContain("min-w-40 flex-1 basis-full sm:basis-auto sm:min-w-64");
  });
  it("server header count is honest when a filter hides rows", () => {
    expect(board).toContain("filtered.length !== servers.length && ` · ${filtered.length} shown`");
  });
});
