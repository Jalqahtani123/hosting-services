import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");
const css = read("src/app/globals.css");

describe("touch-target mechanism in globals.css", () => {
  it("raises the coarse-pointer .btn-sm floor to 44px", () => {
    const block = css.slice(css.indexOf("@media (pointer: coarse) {\n    .btn"));
    const coarse = block.slice(0, block.indexOf("\n}\n"));
    expect(coarse).toContain(".btn.btn-sm, .btn-sm { min-height: 2.75rem; }");
    expect(coarse).not.toContain("2.5rem");
  });
  it("defines the coarse variant and the touch-target utility, without the retired sf variant", () => {
    expect(css).not.toContain("@custom-variant sf");
    expect(css).toContain("@custom-variant coarse (@media (pointer: coarse));");
    const u = css.slice(css.indexOf("@utility touch-target"));
    const util = u.slice(0, u.indexOf("\n}\n"));
    expect(util).toContain("@media (pointer: coarse)");
    expect(util).toContain("&::after");
    expect(util).toContain("2.75rem");
    expect(util).toMatch(/inset-inline/);
    expect(util).not.toMatch(/\b(left|right):/);
  });
});

describe("offenders carry coarse-only tap-size classes", () => {
  const COARSE_ROW = /coarse:min-h-11/;
  it("storefront footer links (desktop height unchanged)", () => {
    const src = read("src/app/(store)/layout.tsx");
    const footer = src.slice(src.indexOf("<footer"));
    const links = footer.match(/<Link [^>]*hover:text-accent-hover[^>]*>/g) ?? [];
    expect(links.length).toBe(8);
    for (const l of links) expect(l).toMatch(/coarse:inline-flex coarse:min-h-11 coarse:items-center/);
  });
  it("brand link", () => expect(read("src/components/brand.tsx")).toMatch(COARSE_ROW));
  it("auth links", () => {
    expect(read("src/components/auth-forms.tsx")).toContain("coarse:inline-flex coarse:min-h-11 coarse:items-center normal-case");
    expect(read("src/components/auth-forms.tsx")).toMatch(/coarse:min-h-11[^>]*>\{t\("auth.forgot"\)\}/);
    expect(read("src/components/auth-forms.tsx")).not.toMatch(/touch-target[^>]*>Forgot/);
    expect(read("src/app/(auth)/register/page.tsx")).toMatch(/coarse:min-h-11[^>]*>\{t\(lang, "auth.signIn"\)\}/);
    expect(read("src/app/(auth)/login/page.tsx")).toMatch(/coarse:min-h-11[^>]*>\{t\(lang, "auth.login.create"\)\}/);
    expect(read("src/app/(auth)/forgot-password/page.tsx")).toMatch(/coarse:min-h-11[^>]*>\{t\(lang, "auth.forgot.back"\)\}/);
  });
  it("404 link", () => expect(read("src/app/not-found.tsx")).toMatch(/btn-sand coarse:min-h-11/));
  it("RAM ticks keep their pinned classes and gain a hit area", () => {
    const src = read("src/components/order/ram-picker.tsx");
    expect(src).toContain("absolute -translate-x-1/2 rounded px-1 text-xs tabular-nums transition\"");
    expect(src).not.toContain("touch-target");
    expect(src).toContain("text-text-secondary hover:text-text-primary");
  });
  it("status uptime bars enlarge vertically only on touch", () => {
    expect(read("src/components/status/uptime-bars.tsx")).toContain("coarse:after:-inset-y-1");
  });
  it("version picker checkbox rows", () => {
    const src = read("src/components/version-picker.tsx");
    expect(src.match(/<label className="flex items-center gap-1.5 coarse:min-h-11">/g)?.length).toBe(2);
    expect(src).not.toContain("sf:");
  });
  it("dashboard overview links and drag handle", () => {
    const board = read("src/components/dashboard/dashboard-board.tsx");
    expect(board).not.toContain("touch-target");
    expect(board).toMatch(/coarse:min-h-11[^>]*>\{t\("dash.board.fullLedger"\)\}/);
    expect(board).toMatch(/coarse:min-h-11[^>]*>\{t\("dash.board.supportDesk"\)\}/);
    expect(board).toMatch(/num coarse:inline-flex coarse:min-h-11/);
    const dnd = read("src/components/dnd.tsx");
    expect(dnd).toContain("coarse:min-h-11 coarse:min-w-11");
    expect(dnd).not.toContain("touch-target");
  });
  it("ticket desk view toggle and filter chips", () => {
    const src = read("src/components/tickets/ticket-desk.tsx");
    expect(src.match(/coarse:inline-flex coarse:min-h-11 coarse:items-center/g)?.length).toBe(4);
  });
  it("extra offenders and btn-* floor", () => {
    expect(read("src/app/(store)/plans/page.tsx")).toMatch(/coarse:min-h-11[^>]*>\{t\(lang, "order.buildCustom"\)\}<\/Link>/);
    expect(read("src/components/admin/user-manager.tsx")).toContain("transition coarse:min-h-11");
    expect(css).toContain(".btn, .btn-primary, .btn-accent, .btn-ghost, .btn-danger { min-height: 2.75rem; }");
  });
  it("version picker labels wrap their checkbox so the row toggles it", () => {
    expect(read("src/components/version-picker.tsx")).toMatch(/<label className="[^"]*coarse:min-h-11"><input type="checkbox"/);
  });
  it("file-manager pin handle hides below sm with a variant utility that beats the base inline-flex", () => {
    const fm = read("src/components/server/file-manager.tsx");
    expect(fm).toContain('<DragHandle {...h} className="max-sm:hidden" />');
    expect(fm).not.toMatch(/<DragHandle[^>]*className="[^"]*(?<!max-sm:)\bhidden\b/);
    expect(read("src/components/dnd.tsx")).toContain('cn("inline-flex items-center justify-center');
  });
  it("demo rail search button grows to 44px on touch (the rail is lg-only, so no lg: variant)", () => {
    const src = read("src/components/demo/demo-chrome.tsx");
    expect(src).toMatch(/<button [^>]*min-h-9 coarse:min-h-11[^>]*data-testid="demo-search-open">/);
  });
  it("no offender uses a desktop-only height fix", () => {
    for (const f of ["src/app/(store)/layout.tsx", "src/components/tickets/ticket-desk.tsx", "src/app/not-found.tsx"]) {
      expect(read(f)).not.toMatch(/\b(?:py-3|h-11)\b[^"]*hover:text-accent-hover/);
    }
  });
});
