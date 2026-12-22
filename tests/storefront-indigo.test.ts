import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");
const css = read("src/app/globals.css");

type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const over = (fg: RGB, a: number, bg: RGB): RGB => fg.map((c, i) => c * a + bg[i] * (1 - a)) as RGB;
const lum = (c: RGB) => {
  const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: RGB, b: RGB) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

const INDIGO_400: RGB = [129, 140, 248];
const INDIGO_300: RGB = [165, 180, 252];
const INDIGO_100 = hex("#e0e7ff");
const INDIGO_200 = hex("#c7d2fe");
const CANVAS = hex("#08080a");
const GLASS = hex("#140c26"); // darkest-to-lightest header glass stops, approximated
const GLASS_LIGHT = hex("#2a1f4a");

describe("storefront indigo accent: scoped CSS", () => {
  it("--color-ice is variable-driven with the silver fallback and --sf-ice is defined only on [data-storefront]", () => {
    expect(css).toContain("--color-ice: var(--sf-ice, #c7c9d1);");
    expect(css).toMatch(/\[data-storefront\] \{[^}]*--sf-ice: #a5b4fc;/);
    expect(css).toMatch(/\[data-storefront\] \{[^}]*--sf-accent: #818cf8;/);
    const rootBlock = css.slice(css.indexOf(":root {"), css.indexOf("html {"));
    expect(rootBlock).not.toContain("--sf-");
    // admin-customisable tokens untouched
    expect(rootBlock).toContain("--brand: #f5f5f7;");
    expect(rootBlock).toContain("--accent: #d4d4d8;");
  });

  it("scopes ghost button, tab pill, input focus, focus outline, accent-color and slider thumb", () => {
    expect(css).toContain("[data-storefront] .btn-ghost {");
    expect(css).toContain('[data-storefront] .btn-ghost:hover:not(:disabled):not([aria-disabled="true"])');
    expect(css).toContain('[data-storefront] .tab-pill[aria-selected="true"]');
    expect(css).toContain("[data-storefront] .tab-pill:hover");
    expect(css).toContain("[data-storefront] .input:focus");
    expect(css).toMatch(/\[data-storefront\] \*, \[data-storefront\] :focus-visible \{ outline-color: var\(--sf-focus\); \}/);
    // explicit scoped outlines keep higher specificity than the blanket colour rule
    expect(css).toContain("[data-storefront] .btn-primary:focus-visible { outline: 2px solid rgba(196, 181, 253, 0.85)");
    expect(css).toContain("[data-storefront] .btn-ghost:focus-visible { outline: 2px solid var(--sf-focus)");
    expect(css).toMatch(/\[data-storefront\] input\[type="checkbox"\][^}]*accent-color: #818cf8/);
    expect(css).toContain("[data-storefront] [data-slider-thumb]");
  });

  it("pinned global classes are unchanged", () => {
    expect(css).toContain("@utility btn-primary {\n    @apply btn bg-[#f5f5f7] text-[#08080a]");
    expect(css).toContain("focus:border-white/30 focus:ring-2 focus:ring-white/15");
    expect(css).toContain("@utility card {\n    @apply rounded-xl border border-white/[0.08] bg-white/[0.03];");
  });

  it("every blur keeps the -webkit- prefix first and the new glass has both fallbacks", () => {
    const block = css.slice(css.indexOf("[data-storefront] .btn-ghost {"), css.indexOf("[data-storefront] .btn-ghost:hover"));
    expect(block.indexOf("-webkit-backdrop-filter")).toBeGreaterThan(-1);
    expect(block.indexOf("-webkit-backdrop-filter")).toBeLessThan(block.indexOf("  backdrop-filter"));
    const supports = css.slice(css.indexOf("@supports not ((backdrop-filter"), css.indexOf("@media (prefers-reduced-transparency: reduce) {\n  .glass-violet"));
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-transparency: reduce) {\n  .glass-violet"));
    expect(supports).toContain("[data-storefront] .btn-ghost {");
    expect(reduced).toMatch(/\[data-storefront\] \.btn-ghost \{[^}]*-webkit-backdrop-filter: blur\(0px\); backdrop-filter: blur\(0px\)/);
  });
});

describe("storefront indigo accent: scope coverage", () => {
  it.each([
    ["src/app/(store)/layout.tsx"],
    ["src/app/(auth)/layout.tsx"],
    ["src/app/error.tsx"],
    ["src/app/not-found.tsx"],
  ])("%s root carries data-storefront", (f) => {
    expect(read(f)).toMatch(/data-storefront[ >]/);
  });

  it("the dashboard and admin shells are not scoped", () => {
    for (const f of ["src/components/app-shell.tsx"]) expect(read(f)).not.toContain("data-storefront");
  });
});

describe("storefront-only files no longer use stark white or silver controls", () => {
  const files = [
    "src/components/order/order-wizard.tsx",
    "src/components/order/mode-switch.tsx",
    "src/app/(store)/servers/page.tsx",
    "src/components/status/public-servers.tsx",
    "src/components/status/uptime-bars.tsx",
    "src/components/demo/demo-tabs.tsx",
    "src/components/demo/demo-doctor.tsx",
    "src/components/demo/source-badge.tsx",
    // not listed: demo-panel.tsx (the demo wears the real panel's neutral app scope now, see app-contrast.test.ts), demo-plugins-tab.tsx (its switch keeps bg-zinc-200 with an sf: override, pinned above) and
    // nether-converter.tsx (shared with the landing page, retint pinned above)
    "src/components/oauth-buttons.tsx",
  ];
  const bad = ["border-ice ", "bg-ice/[0.07]", "bg-zinc-200", "bg-brand text-[#08080a]", "bg-white text-zinc-900", "focus-visible:ring-brand", "bg-white/[0.1] text-white", "bg-white/10 text-zinc-200", "rounded-full bg-white shadow", "bg-ice text-canvas"];
  it.each(files)("%s has no known-bad class tokens", (f) => {
    const src = read(f);
    for (const t of bad) expect(src, `${f} still contains ${t}`).not.toContain(t);
  });

  it("components shared with admin previews retint only through the sf: variant", () => {
    expect(css).toContain("@custom-variant sf ([data-storefront] &);");
    const shared = ["src/components/storefront/platform-features.tsx", "src/components/storefront/network-showcase.tsx", "src/components/storefront/sections.tsx"];
    for (const f of shared) {
      const src = read(f);
      expect(src, f).toContain("sf:bg-indigo-");
      // default (admin) classes are still there
      expect(src, f).toMatch(/bg-white\/(10|\[0\.07\]|15)/);
    }
    // the plugin switches are neutral now (the demo wears the real panel's app scope): no sf: variants left in the demo files except the shared converter
    expect(read("src/components/demo/demo-plugins-tab.tsx")).not.toMatch(/sf:|indigo/);
    // the converter that stayed on the landing page retints through sf: too
    expect(read("src/components/demo/nether-converter.tsx")).toContain("sf:bg-indigo-400/[0.14]");
  });

  it("selected tiles are explicit indigo", () => {
    const src = read("src/components/order/order-wizard.tsx");
    expect(src).toContain("border-indigo-300/50 bg-indigo-400/[0.10] ring-1 ring-indigo-300/25");
    expect(src).toContain("hover:border-indigo-300/30");
  });
});

describe("top-up modal on public pages", () => {
  it("only the order wizard opts in, and the card retints selected states via sf: only", () => {
    expect(read("src/components/order/order-wizard.tsx")).toMatch(/<TopUpModal\s+storefront\b/);
    const card = read("src/components/wallet/bank-topup-card.tsx");
    expect(card).toContain("sf:border-indigo-300/50 sf:bg-indigo-400/[0.16] sf:text-indigo-50");
    expect(card).toContain("sf:bg-indigo-400/[0.16]");
    // default (dashboard) selected look is still there
    expect(card).toContain("border-white/40 bg-white/[0.12] text-white");
    expect(read("src/components/dashboard/dashboard-board.tsx")).not.toContain("storefront");
    expect(read("src/components/wallet/topup-button.tsx")).not.toContain("storefront");
  });
});

describe("order summary never clips on desktop", () => {
  const wizard = read("src/components/order/order-wizard.tsx");
  const picker = read("src/components/order/ram-picker.tsx");
  it("grid track can shrink and the aside can too", () => {
    expect(wizard).toContain("lg:grid-cols-[minmax(0,1fr)_360px]");
    expect(wizard).toContain('<aside className="min-w-0 lg:sticky');
  });
  it("labels shrink and values never wrap or shrink", () => {
    for (const id of ['data-testid="summary-price"', 'data-testid="summary-total"', "data-testid={`summary-${r.id}`}", "data-testid={`limit-qty-${r.id}`}"]) {
      const line = picker.split("\n").find((l) => l.includes(id))!;
      expect(line, id).toContain("shrink-0 whitespace-nowrap");
      expect(line, id).toContain('dir="ltr"');
    }
    expect(picker).toContain("min-w-0 text-zinc-200");
    expect(picker).toContain("w-20 max-w-full");
  });
  it("shared ram-picker keeps its default look: gauge falls back to --accent", () => {
    expect(picker).toContain('stroke="var(--sf-accent, var(--accent))"');
    expect(picker).toContain("border-2 border-ice bg-white");
  });
});

describe("storefront indigo accent: contrast (WCAG)", () => {
  const surfaces: [string, RGB][] = [["canvas", CANVAS], ["glass dark", GLASS], ["glass light", GLASS_LIGHT]];
  for (const [name, surface] of surfaces) {
    for (const alpha of [0.10, 0.16]) {
      const fill = over(INDIGO_400, alpha, surface);
      it(`indigo-100 and indigo-200 text on ${alpha} indigo fill over ${name} is >= 4.5:1`, () => {
        expect(ratio(INDIGO_100, fill)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(INDIGO_200, fill)).toBeGreaterThanOrEqual(4.5);
      });
    }
    it(`lavender --sf-ice text on ${name} is >= 4.5:1`, () => {
      expect(ratio(INDIGO_300, surface)).toBeGreaterThanOrEqual(4.5);
    });
    it(`focus outline and field border against ${name} are >= 3:1`, () => {
      expect(ratio(over(INDIGO_300, 0.85, surface), surface)).toBeGreaterThanOrEqual(3);
      expect(ratio(over(INDIGO_300, 0.55, surface), surface)).toBeGreaterThanOrEqual(3);
    });
  }
  it("toggle track indigo-400 against the canvas is >= 3:1", () => {
    expect(ratio(INDIGO_400, CANVAS)).toBeGreaterThanOrEqual(3);
  });
  it("Google dark-theme button text is AA on its fill", () => {
    expect(ratio(hex("#e3e3e3"), over(hex("#131314"), 0.8, CANVAS))).toBeGreaterThanOrEqual(4.5);
  });
});
