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

const PURPLE = new RegExp(["vio" + "let", "pur" + "ple", "ind" + "igo", "lav" + "ender"].join("|"), "i");
const GOLD: RGB = [217, 164, 65];
const GOLD_HOVER = hex("#e6b555");
const GOLD_PALE = hex("#fef3c7"); // amber-100
const GOLD_SOFT = hex("#fde68a"); // amber-200
const CANVAS = hex("#090b0e");
const SURFACE = hex("#11151b");
const ELEVATED = hex("#171c24");

describe("storefront gold accent: scoped CSS", () => {
  it("--color-ice is variable-driven and --sf-* gold tokens are defined only on [data-storefront]", () => {
    expect(css).toContain("--color-ice: var(--sf-ice, #c7c9d1);");
    expect(css).toMatch(/\[data-storefront\] \{[^}]*--sf-ice: #e6b555;/);
    expect(css).toMatch(/\[data-storefront\] \{[^}]*--sf-accent: #d9a441;/);
    const rootBlock = css.slice(css.indexOf(":root {"), css.indexOf("html {"));
    expect(rootBlock).not.toContain("--sf-");
    expect(rootBlock).toContain("--accent-primary: #d9a441;");
    expect(rootBlock).toContain("--accent-text: #090b0e;");
  });

  it("scopes ghost button, tab pill, input focus, focus outline, accent-color and slider thumb", () => {
    expect(css).toContain("[data-storefront] .btn-ghost {");
    expect(css).toContain('[data-storefront] .btn-ghost:hover:not(:disabled):not([aria-disabled="true"])');
    expect(css).toContain('[data-storefront] .tab-pill[aria-selected="true"]');
    expect(css).toContain("[data-storefront] .tab-pill:hover");
    expect(css).toContain("[data-storefront] .input:focus");
    expect(css).toMatch(/\[data-storefront\] \*, \[data-storefront\] :focus-visible \{ outline-color: var\(--sf-focus\); \}/);
    // explicit scoped outlines keep higher specificity than the blanket colour rule
    expect(css).toContain("[data-storefront] .btn-ghost:focus-visible { outline: 2px solid var(--sf-focus)");
    expect(css).toMatch(/\[data-storefront\] input\[type="checkbox"\][^}]*accent-color: var\(--accent-primary\)/);
    expect(css).toContain("[data-storefront] [data-slider-thumb]");
  });

  it("btn-primary is gold with dark text globally; there is no storefront-only primary override", () => {
    expect(css).toMatch(/@utility btn-primary \{\s*@apply btn bg-accent-primary text-accent-text hover:bg-accent-hover/);
    expect(css).not.toMatch(/\[data-storefront\] \.btn-primary/);
    expect(css).toContain("focus:border-accent-primary focus:ring-1 focus:ring-accent-primary/40");
  });

  it("surfaces are flat: no blur anywhere and no purple colours", () => {
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(PURPLE);
    expect(css).not.toMatch(/#(6d28d9|7c3aed|8b5cf6|a78bfa|818cf8|a5b4fc|c4b5fd|ede9fe)/i);
  });

  it("respects reduced motion for entrances, staggers and live pulses", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.glass-backdrop, \.glass-sheet[^}]*\.stagger-in > \*[^}]*animation: none !important/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.live-dot::after \{ animation: none !important/);
  });
});

describe("storefront gold accent: scope coverage", () => {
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
    // sections.tsx still carries the home-hidden presets showcase on the sf: variant
    const sections = read("src/components/storefront/sections.tsx");
    expect(sections).toMatch(/sf:bg-amber-/);
    expect(sections).toMatch(/bg-white\/(10|\[0\.07\]|15)/);
    // the other shared components are fully token based: no legacy white/zinc/amber utilities, no sf: overrides
    for (const f of ["src/components/storefront/platform-features.tsx", "src/components/storefront/network-showcase.tsx"]) {
      const src = read(f);
      expect(src, f).not.toMatch(/\b(text-zinc-|text-white|bg-white\/|sf:[a-z-]*amber)/);
      expect(src, f).toMatch(/border-border-subtle/);
      expect(src, f).toMatch(/text-text-(primary|secondary)/);
    }
    // the plugin switches are neutral now (the demo wears the real panel's app scope): no sf: variants left in the demo files except the shared converter
    expect(read("src/components/demo/demo-plugins-tab.tsx")).not.toMatch(/sf:/);
    // the converter that stayed on the landing page retints through sf: too
    expect(read("src/components/demo/nether-converter.tsx")).toMatch(/sf:bg-amber-/);
  });

  it("selected tiles use the accent tokens", () => {
    const src = read("src/components/order/order-wizard.tsx");
    expect(src).toContain("border-accent-primary bg-accent-muted");
    expect(src).toContain("hover:border-border-strong");
    expect(src).not.toMatch(/\b(text-zinc-|text-white|bg-white|amber-|backdrop-blur)/);
  });
});

describe("top-up modal on public pages", () => {
  it("only the order wizard opts in, and the card retints selected states via sf: only", () => {
    expect(read("src/components/order/order-wizard.tsx")).toMatch(/<TopUpModal\s+storefront\b/);
    const card = read("src/components/wallet/bank-topup-card.tsx");
    expect(card).toContain("sf:border-amber-300/50 sf:bg-amber-400/[0.16] sf:text-amber-50");
    expect(card).toContain("sf:bg-amber-400/[0.16]");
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
    expect(picker).toContain("min-w-0 text-text-primary");
    expect(picker).toContain("w-20 max-w-full");
  });
  it("shared ram-picker uses the accent tokens for gauge and slider thumb", () => {
    expect(picker).toContain('stroke="var(--accent-primary)"');
    expect(picker).toContain("border-2 border-accent-primary bg-bg-canvas");
  });
});

describe("storefront gold accent: contrast (WCAG)", () => {
  const surfaces: [string, RGB][] = [["canvas", CANVAS], ["surface", SURFACE], ["elevated", ELEVATED]];
  for (const [name, surface] of surfaces) {
    for (const alpha of [0.10, 0.16]) {
      const fill = over(GOLD, alpha, surface);
      it(`pale and soft gold text on ${alpha} gold fill over ${name} is >= 4.5:1`, () => {
        expect(ratio(GOLD_PALE, fill)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(GOLD_SOFT, fill)).toBeGreaterThanOrEqual(4.5);
      });
    }
    it(`--sf-ice gold text on ${name} is >= 4.5:1`, () => {
      expect(ratio(GOLD_HOVER, surface)).toBeGreaterThanOrEqual(4.5);
    });
    it(`focus outline and field border against ${name} are >= 3:1`, () => {
      expect(ratio(over(GOLD_HOVER, 0.85, surface), surface)).toBeGreaterThanOrEqual(3);
      expect(ratio(over(GOLD, 0.55, surface), surface)).toBeGreaterThanOrEqual(3);
    });
  }
  it("btn-primary: dark text on gold rest and hover is >= 4.5:1", () => {
    expect(ratio(CANVAS, GOLD)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(CANVAS, GOLD_HOVER)).toBeGreaterThanOrEqual(4.5);
  });
  it("toggle track gold against the canvas is >= 3:1", () => {
    expect(ratio(GOLD, CANVAS)).toBeGreaterThanOrEqual(3);
  });
  it("Google dark-theme button text is AA on its fill", () => {
    expect(ratio(hex("#e3e3e3"), over(hex("#131314"), 0.8, CANVAS))).toBeGreaterThanOrEqual(4.5);
  });
});
