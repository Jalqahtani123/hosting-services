import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");

function lin(c: number) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
type Rgb = [number, number, number];
function lum([r, g, b]: Rgb) {
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function blend(fg: Rgb, a: number, bg: Rgb): Rgb {
  return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)) as Rgb;
}
function ratio(fg: Rgb, a: number, bg: Rgb) {
  const l1 = lum(blend(fg, a, bg));
  const l2 = lum(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;

const SURFACES = ["#171c24", "#11151b", "#090b0e"].map(hex);
const ZINC400 = hex("#a1a1aa");
const ZINC500 = hex("#71717a");
const WHITE: Rgb = [255, 255, 255];
const GOLD300 = hex("#fcd34d");

describe("WCAG contrast of helper text colours", () => {
  it("passes AA (4.5:1) on every realistic surface", () => {
    for (const bg of SURFACES) {
      expect(ratio(ZINC400, 1, bg)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(WHITE, 0.58, bg)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(GOLD300, 0.85, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("documents that zinc-500 and white/45 fail on the worst surface", () => {
    expect(ratio(ZINC500, 1, SURFACES[0])).toBeLessThan(4.5);
    expect(ratio(WHITE, 0.45, SURFACES[0])).toBeLessThan(4.5);
  });
});

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

// Whole public trees are scanned, plus explicit extra public/shared-with-public files.
const PUBLIC_FILES = [
  ...["src/components/storefront", "src/components/status", "src/components/demo", "src/app/(store)", "src/app/(auth)"].flatMap(walk),
  "src/components/policy-page.tsx",
  "src/components/wallet/topup-modal.tsx",
  "src/components/auth-forms.tsx",
  "src/components/oauth-buttons.tsx",
  "src/components/order/order-wizard.tsx",
];

// Allowed leftovers (file -> reason). None currently needed in the scanned files.
const ALLOW: Record<string, string> = {};

describe("no low-contrast zinc helper text on public files", () => {
  it("scans a non-trivial set of files", () => {
    expect(PUBLIC_FILES.length).toBeGreaterThan(20);
  });
  for (const f of PUBLIC_FILES) {
    it(f, () => {
      if (ALLOW[f]) return;
      const src = read(f);
      expect(src).not.toMatch(/text-zinc-(500|600)/);
      expect(src).not.toMatch(/decoration-zinc-600/);
    });
  }
  it("brightened the storefront timestamps and kept the line-through", () => {
    expect(read("src/components/storefront/sections.tsx")).not.toMatch(/text-amber-300\/70/);
    // the disabled-plugin strike-through moved with the plugin list to the demo's Plugins tab
    expect(read("src/components/demo/demo-plugins-tab.tsx")).toContain("line-through decoration-text-muted/60");
  });
});

describe("shared files pair text-zinc-500 with the storefront-scoped sf:text-zinc-400", () => {
  // The 20px/600 "GB" is NOT WCAG large text (needs 18.66px bold 700 or 24px), so it is paired too.
  for (const f of ["src/components/brand.tsx", "src/components/version-picker.tsx"]) {
    it(f, () => {
      const lines = read(f).split("\n").filter((l) => /text-zinc-500/.test(l));
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines) expect(l).toContain("sf:text-zinc-400");
    });
  }
  it("ram-picker is fully token based: helper text uses text-text-secondary (AA on every surface), no zinc", () => {
    const src = read("src/components/order/ram-picker.tsx");
    expect(src).not.toMatch(/\b(text-zinc-|text-white|sf:|text-ice|bg-white)/);
    expect(src).toMatch(/text-xl font-semibold text-text-secondary/);
  });
});

describe("shared/dashboard files keep their default zinc classes", () => {
  it("primitives, global-chrome and tickets are untouched (no sf: zinc overrides, zinc-500 still present)", () => {
    for (const f of ["src/components/ui/primitives.tsx", "src/components/global-chrome.tsx", "src/components/tickets/ticket-desk.tsx", "src/components/tickets/ticket-board.tsx"]) {
      const src = read(f);
      expect(src).not.toContain("sf:text-zinc-400");
      expect(src).toMatch(/text-zinc-(500|600)/);
    }
  });
});

describe("globals.css scoped brightening", () => {
  const css = read("src/app/globals.css");
  it("lifts eyebrow and input placeholder to white/58 in storefront and sand contexts", () => {
    expect(css).toMatch(/\[data-storefront\] \.eyebrow[^{]*\.topup-glass-panel \.eyebrow\s*\{\s*color: rgb\(255 255 255 \/ 0\.58\);/);
    expect(css).toMatch(/\[data-storefront\] \.input::placeholder[^{]*\.topup-glass-panel \.input::placeholder\s*\{\s*color: rgb\(255 255 255 \/ 0\.58\);/);
  });
  it("keeps the neutral global defaults", () => {
    expect(css).toContain("text-[11px] font-medium uppercase tracking-[0.08em] text-white/50");
    expect(css).toContain("placeholder:text-white/50");
  });
});

describe("billing/top-up constraints are untouched", () => {
  it("topup-requests still creates the BILLING website ticket", () => {
    expect(read("src/actions/topup-requests.ts")).toContain("await ensureTopupWebsiteTicket(");
    expect(read("src/actions/topup-requests.ts")).toContain("async function ensureTopupWebsiteTicket(");
  });
  it("bank-topup-card keeps separate bank-transfer and Discord branches", () => {
    const src = read("src/components/wallet/bank-topup-card.tsx");
    expect(src).toContain('created.method === "BANK_TRANSFER"');
    expect(src).toContain('created.method === "DISCORD_TICKET"');
  });
});
