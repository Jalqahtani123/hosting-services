import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");
const css = read("src/app/globals.css").replace(/\/\* @lg-glass:start \*\/[\s\S]*?\/\* @lg-glass:end \*\//, ""); // blur lives only inside the lg-* glass block (see motion-polish.test.ts)

type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const over = (fg: RGB, a: number, bg: RGB): RGB => fg.map((c, i) => c * a + bg[i] * (1 - a)) as RGB;
const lum = (c: RGB) => {
  const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: RGB, b: RGB) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

const RETIRED_GOLD = /#d9a441|#e6b555|rgba?\((?:217, ?164, ?65|230, ?181, ?85)/i;
const GOLD: RGB = hex("#7c3aed"); // --accent-primary (fill)
const TINT: RGB = [139, 92, 246]; // the tint the --accent-muted / --sf-fill layers are made of
const GOLD_HOVER = hex("#c4b5fd"); // --accent-hover (text)
const GOLD_PALE = hex("#a78bfa"); // --accent-fg (text)
const GOLD_SOFT = hex("#c4b5fd");
const WHITE = hex("#ffffff");
const CANVAS = hex("#090b0e");
const SURFACE = hex("#11151b");
const ELEVATED = hex("#171c24");

describe("storefront gold accent: scoped CSS", () => {
  it("the legacy ice and ember theme colours are gone and --sf-* gold tokens are defined only on [data-storefront]", () => {
    expect(css).not.toMatch(/--color-(ice|ember|surface2?|canvas|line):|--sf-ice/);
    expect(css).toMatch(/\[data-storefront\] \{[^}]*--sf-accent: #8b5cf6;/);
    const rootBlock = css.slice(css.indexOf(":root {"), css.indexOf("html {"));
    expect(rootBlock).not.toContain("--sf-");
    expect(rootBlock).toContain("--accent-primary: #7c3aed;");
    expect(rootBlock).toContain("--accent-text: #ffffff;");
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

  it("btn-primary is violet with white text globally; there is no storefront-only primary override", () => {
    expect(css).toMatch(/@utility btn-primary \{\s*@apply btn bg-accent-primary text-accent-text hover:bg-accent-strong/);
    expect(css).not.toMatch(/\[data-storefront\] \.btn-primary/);
    expect(css).toContain("focus:border-accent-primary focus:ring-1 focus:ring-accent-fg/40");
  });

  it("no blur outside the lg-* glass block and no retired gold", () => {
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(RETIRED_GOLD);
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
    // not listed: demo-panel.tsx (the demo wears the real panel's neutral app scope now, see app-contrast.test.ts), demo-plugins-tab.tsx and nether-converter.tsx (both fully token based now, no sf: variants)
    "src/components/oauth-buttons.tsx",
  ];
  const bad = ["border-ice ", "bg-ice/[0.07]", "bg-zinc-200", "bg-brand text-[#08080a]", "bg-white text-zinc-900", "focus-visible:ring-brand", "bg-white/[0.1] text-white", "bg-white/10 text-zinc-200", "rounded-full bg-white shadow", "bg-ice text-canvas"];
  it.each(files)("%s has no known-bad class tokens", (f) => {
    const src = read(f);
    for (const t of bad) expect(src, `${f} still contains ${t}`).not.toContain(t);
  });

  it("no component retints through the retired sf: variant", () => {
    expect(css).not.toContain("@custom-variant sf");
    // sections.tsx still carries the home-hidden presets showcase on the sf: variant
    const sections = read("src/components/storefront/sections.tsx");
    expect(sections).not.toMatch(/sf:|amber-/);
    expect(sections).toMatch(/bg-accent-muted/);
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
    expect(read("src/components/demo/nether-converter.tsx")).not.toMatch(/sf:|amber-/);
  });

  it("selected tiles use the accent tokens", () => {
    const src = read("src/components/order/order-wizard.tsx");
    expect(src).toContain("border-accent-primary bg-accent-muted");
    expect(src).toContain("hover:border-border-strong");
    expect(src).not.toMatch(/\b(text-zinc-|text-white|bg-white|amber-|backdrop-blur)/);
  });
});

describe("top-up modal on public pages", () => {
  it("only the order wizard opts in, and the card selected states use accent tokens", () => {
    expect(read("src/components/order/order-wizard.tsx")).toMatch(/<TopUpModal\s+storefront\b/);
    const card = read("src/components/wallet/bank-topup-card.tsx");
    // selected states use the shared accent tokens, so no per-surface sf: retint is needed
    expect(card).not.toMatch(/sf:|amber-/);
    expect(card).toContain("border-accent-primary bg-accent-muted text-text-primary");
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
      const fill = over(TINT, alpha, surface);
      it(`pale and soft gold text on ${alpha} gold fill over ${name} is >= 4.5:1`, () => {
        expect(ratio(GOLD_PALE, fill)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(GOLD_SOFT, fill)).toBeGreaterThanOrEqual(4.5);
      });
    }
    it(`accent-hover gold text on ${name} is >= 4.5:1`, () => {
      expect(ratio(GOLD_HOVER, surface)).toBeGreaterThanOrEqual(4.5);
    });
    it(`focus outline and field border against ${name} are >= 3:1`, () => {
      expect(ratio(over(GOLD_PALE, 0.85, surface), surface)).toBeGreaterThanOrEqual(3);
      expect(ratio(over(GOLD_PALE, 0.75, surface), surface)).toBeGreaterThanOrEqual(3);
    });
  }
  it("btn-primary: white text on violet rest and hover (--accent-strong) is >= 4.5:1", () => {
    expect(ratio(WHITE, GOLD)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(WHITE, hex("#6d28d9"))).toBeGreaterThanOrEqual(4.5);
  });
  it("toggle track gold against the canvas is >= 3:1", () => {
    expect(ratio(GOLD, CANVAS)).toBeGreaterThanOrEqual(3);
  });
  it("Google dark-theme button text is AA on its fill", () => {
    expect(ratio(hex("#e3e3e3"), over(hex("#131314"), 0.8, CANVAS))).toBeGreaterThanOrEqual(4.5);
  });
});
