import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/actions/lifecycle", () => ({ joinWaitlist: vi.fn() }));
vi.mock("@/actions/topup-requests", () => ({ createTopupRequestAction: vi.fn(), openTopupWebsiteTicketAction: vi.fn() }));
vi.mock("@/components/ui/use-action", () => ({ useAction: () => ({ run: vi.fn(), pending: false }) }));
vi.mock("@/components/ui/primitives", () => ({ Modal: () => null }));
vi.mock("@/components/policy-page", () => ({ PolicyNotice: () => null }));
vi.mock("@/components/time-ago", () => ({ TimeAgo: () => null }));

import { CapacityBadge, capacityHeadline, inUseLine, spotsStatusLine } from "@/components/storefront/capacity-badge";
import { WaitlistForm } from "@/components/storefront/waitlist-form";
import { StorefrontSections } from "@/components/storefront/sections";
import { LangSwitch } from "@/components/storefront/lang-switch";
import { fullSpotsMessage } from "@/lib/capacity-math";
import { DICT, translate } from "@/lib/i18n-dict";
import { TOPUP_MODAL_BACKDROP_CLASS, TOPUP_MODAL_PANEL_CLASS } from "@/components/wallet/topup-modal";
import { TOPUP_BUTTON_FOCUS_CLASS, TOPUP_FOCUS_CLASS } from "@/components/wallet/bank-topup-card";
import type { StoreCapacity } from "@/lib/store-types";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const cap = (o: Partial<StoreCapacity> = {}): StoreCapacity => ({ maxSlots: 10, maxRamGb: 24, remainingSlots: 5, remainingRamGb: 14, outOfStock: false, spotsMax: 10, spotsUsed: 5, spotsRemaining: 5, ...o });

describe("capacity headline", () => {
  const noMax = cap({ spotsMax: 0, spotsUsed: 2, spotsRemaining: 0, remainingSlots: 0, outOfStock: true });
  it("never prints a /0 ratio or 'Occupied' when no spot limit is set (EN and AR)", () => {
    for (const lang of ["en", "ar"] as const) {
      const h = capacityHeadline(noMax, lang);
      expect(h).not.toMatch(/\/\s*0/);
      expect(h).not.toContain("Occupied");
      expect(h).not.toContain("مشغول");
    }
    expect(capacityHeadline(noMax, "en")).toBe("Currently Full");
    expect(capacityHeadline(noMax, "ar")).toBe("ممتلئ حالياً");
  });
  it("shows the ratio when a limit exists and the strict full state", () => {
    const full = cap({ spotsMax: 4, spotsUsed: 4, spotsRemaining: 0, remainingSlots: 0, outOfStock: true });
    expect(capacityHeadline(full, "en")).toBe("Currently Full (4/4 Occupied)");
    expect(capacityHeadline(full, "ar")).toContain("4/4");
    expect(capacityHeadline(cap(), "en")).toBe("5 / 10 Hosting Spots Open");
  });
  it("RAM / guard out-of-stock keeps cap.out", () => {
    expect(capacityHeadline(cap({ outOfStock: true, remainingRamGb: 0 }), "en")).toBe(translate("en", "cap.out"));
  });
  it("status line and in-use line guard max <= 0", () => {
    expect(spotsStatusLine({ max: 0, used: 2, remaining: 0 }, "en")).toBe("Currently Full");
    expect(spotsStatusLine({ max: 0, used: 2, remaining: 0 }, "ar")).not.toMatch(/\/\s*0/);
    expect(spotsStatusLine({ max: 3, used: 3, remaining: 0 }, "en")).toBe("Currently Full (3/3 Occupied)");
    expect(spotsStatusLine({ max: 3, used: 1, remaining: 2 }, "en")).toBe("2 of 3 hosting spots open");
    expect(inUseLine(2, 0, "", "en")).toBe("2 in use");
    expect(inUseLine(2, 0, " GB", "ar")).not.toMatch(/\bمن 0/);
    expect(inUseLine(2, 10, "", "en")).toBe("2 of 10 in use");
  });
  it("new i18n keys exist in both languages", () => {
    for (const k of ["cap.fullNoMax", "status.spotsFullNoMax", "waitlist.heading", "cap.usedOnly"]) {
      expect(DICT[k]?.en.trim(), k).toBeTruthy();
      expect(DICT[k]?.ar.trim(), k).toBeTruthy();
    }
  });
});

describe("waitlist card vs capacity pill", () => {
  const full = cap({ spotsMax: 0, spotsUsed: 2, spotsRemaining: 0, remainingSlots: 0, outOfStock: true });
  const text = (html: string) => html.replace(/&#x27;/g, "'").replace(/<[^>]*>/g, "|").split("|").map((t) => t.trim()).filter(Boolean);
  it("heading, pill and paragraph are three distinct strings", () => {
    for (const lang of ["en", "ar"] as const) {
      const form = text(renderToStaticMarkup(createElement(WaitlistForm, { lang })));
      const pill = text(renderToStaticMarkup(createElement(CapacityBadge, { capacity: full, lang })));
      const heading = translate(lang, "waitlist.heading");
      const para = translate(lang, "waitlist.title");
      expect(form).toContain(heading);
      expect(form).toContain(para);
      expect(pill).toEqual([capacityHeadline(full, lang)]);
      expect(new Set([heading, para, pill[0]]).size).toBe(3);
      expect(para).not.toContain(pill[0]);
      expect(para).not.toContain(translate(lang, "cap.out"));
    }
    const html = renderToStaticMarkup(createElement(CapacityBadge, { capacity: full, lang: "en" }));
    expect(html).toContain('data-tone="danger"');
    expect(html).toContain("pill-sand");
  });
});

// ── contrast ──
type Rgba = [number, number, number, number];
const hex = (h: string): Rgba => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 1];
const comp = (fg: Rgba, bg: Rgba): Rgba => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1) as Rgba;
const lum = (c: Rgba) => {
  const [r, g, b] = c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: Rgba, b: Rgba) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const RETIRED_GOLD = /#d9a441|#e6b555|rgba?\((?:217, ?164, ?65|230, ?181, ?85)/i;
const CANVAS = hex("#090b0e");
const SURFACE = hex("#11151b");
const TEXT = hex("#f3f4f6");
const VIOLET = hex("#7c3aed");
const VIOLET_HOVER = hex("#6d28d9");
const WHITE = hex("#ffffff");

describe("violet contrast (>= 4.5:1 for text, >= 3:1 for focus indicators)", () => {
  for (const [name, back] of [["canvas", CANVAS], ["surface", SURFACE]] as const) {
    it(`btn-sand: white text on violet rest and hover over ${name}`, () => {
      expect(ratio(WHITE, VIOLET)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(WHITE, VIOLET_HOVER)).toBeGreaterThanOrEqual(4.5);
    });
    it(`ghost button, pill and language switch text over ${name}`, () => {
      const ghost = comp([139, 92, 246, 0.2], back); // hover state of btn-sand-ghost
      expect(ratio(TEXT, ghost)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(hex("#c4b5fd"), ghost)).toBeGreaterThanOrEqual(4.5); // active language (accent-hover)
      expect(ratio(hex("#9ca3af"), ghost)).toBeGreaterThanOrEqual(4.5); // inactive language (text-secondary)
      const pill = comp([139, 92, 246, 0.16], back);
      expect(ratio(hex("#f4f4f5"), pill)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(hex("#fecaca"), comp([239, 68, 68, 0.12], back))).toBeGreaterThanOrEqual(4.5); // danger pill
    });
    it(`focus ring and field border over ${name} are >= 3:1`, () => {
      expect(ratio(comp([167, 139, 250, 0.85], back), back)).toBeGreaterThanOrEqual(3);
      expect(ratio(comp([167, 139, 250, 0.75], back), back)).toBeGreaterThanOrEqual(3); // --sf-border-strong
    });
  }
});

describe("globals.css Obsidian & Violet liquid glass", () => {
  const css = src("src/app/globals.css").replace(/\/\* @lg-glass:start \*\/[\s\S]*?\/\* @lg-glass:end \*\//, ""); // the dedicated lg-* glass block is the one place blur is allowed (pinned in motion-polish.test.ts)
  const body = (sel: string) => css.match(new RegExp(`^${sel.replace(/[.\[\]()]/g, "\\$&")} \\{([^}]*)\\}`, "m"))?.[1] ?? "";
  it("defines the violet accent and carbon tokens", () => {
    expect(css).toContain("--accent-primary: #7c3aed;");
    expect(css).toContain("--accent-strong: #6d28d9;");
    expect(css).toContain("--accent-fg: #a78bfa;");
    expect(css).toContain("--accent-hover: #c4b5fd;");
    expect(css).toContain("--accent-text: #ffffff;");
    expect(css).toContain("--bg-canvas: #090b0e;");
    expect(css).toContain("--bg-surface: #11151b;");
    expect(css).toContain("--border-subtle: #232a35;");
  });
  it("has no retired gold and no blur outside the lg-* glass block", () => {
    expect(css).not.toMatch(RETIRED_GOLD);
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(/(^|[^-])blur\(/);
  });
  it("sand surfaces are hairline-bordered translucent glass layers (fill from tokens, no filters)", () => {
    for (const c of [".glass-sand", ".pill-sand", ".glass-sand-bar"]) {
      const b = body(c);
      expect(b, c).toMatch(/border(-bottom)?: 1px solid/);
      expect(b, c).toMatch(/background: (var\(--[a-z-]+\)|rgba)/);
      expect(b, c).not.toMatch(/filter/);
    }
    expect(body(".glass-sand")).toContain("background: var(--glass-fill)");
  });
  it("btn-sand and the global btn-primary are violet with white text", () => {
    expect(body(".btn-sand")).toContain("background: var(--accent-primary)");
    expect(body(".btn-sand")).toContain("color: var(--accent-text)");
    expect(css).toMatch(/@utility btn-primary \{\s*@apply btn bg-accent-primary text-accent-text hover:bg-accent-strong/);
    expect(css).not.toMatch(/\[data-storefront\] \.btn-primary \{/); // no storefront-only override any more
  });
  it("hover brightening is guarded against disabled buttons", () => {
    expect(css).not.toMatch(/\.btn-sand(-ghost)?:hover \{/);
    expect(css.match(/\.btn-sand(-ghost)?:hover:not\(:disabled\):not\(\[aria-disabled="true"\]\)/g)).toHaveLength(2);
    expect(css).toContain('.btn-sand[aria-disabled="true"], .btn-sand-ghost[aria-disabled="true"] { cursor: not-allowed; opacity: 0.5; }');
  });
  it("respects reduced motion and reduced transparency", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.glass-backdrop, \.glass-sheet[^}]*animation: none !important/);
    expect(css).toMatch(/@media \(prefers-reduced-transparency: reduce\) \{[^}]*\.glass-backdrop \{ background: rgba\(0, 0, 0, 0\.8\)/);
    expect(css).toMatch(/:root \{ --glass-fill: var\(--bg-surface\); --glass-fill-elev: var\(--bg-elevated\); --inset-fill: var\(--bg-inset\); \}/); // cards go solid via tokens, so utility bg-* still wins
  });
  it("keeps the dashboard/admin primitives on hairline glass cards", () => {
    expect(css).toMatch(/\.glass-panel \{[^}]*border: 1px solid var\(--border-subtle\);[^}]*background: var\(--glass-fill\)/);
  });
});

describe("landing wiring", () => {
  const hero = () => {
    const ctx = {
      settings: { homepageSections: [{ id: "h", type: "HeroBanner", visible: true, props: { title: "T", subtitle: "S", ctaText: "Build", ctaHref: "/configure", secondaryText: "Live Demo", secondaryHref: "/demo" } }], homepageSectionsAr: {}, currency: "QAR", discordInviteUrl: null },
      network: [],
      capacity: cap(),
      lang: "en",
    };
    return renderToStaticMarkup(createElement(StorefrontSections, ctx as never));
  };
  const classOf = (html: string, testid: string) => html.match(new RegExp(`<[^>]*data-testid="${testid}"[^>]*>`))?.[0] ?? "";
  it("hero renders flat sand panels, a sand pill and gold CTAs, with no purple", () => {
    const html = hero();
    expect(classOf(html, "hero-panel-preview")).toMatch(/class="[^"]*\bglass-sand\b/);
    expect(classOf(html, "trust-badges")).toMatch(/class="[^"]*\bglass-sand\b/);
    expect(classOf(html, "capacity-badge")).toMatch(/class="[^"]*\bpill-sand\b/);
    expect(html).toMatch(/<a[^>]*class="[^"]*\bbtn-sand\b[^"]*"[^>]*>Build</);
    // exactly one primary (configure) and one secondary (live demo) hero action (the stored /demo href)
    expect(html.match(/\bbtn-sand\b(?!-)/g)).toHaveLength(1);
    expect(html.match(/<a[^>]*href="\/demo"[^>]*class="[^"]*\bbtn-sand-ghost\b|<a[^>]*class="[^"]*\bbtn-sand-ghost\b[^"]*"[^>]*href="\/demo"/g)).toHaveLength(1);
    expect(html).not.toMatch(/\bbtn-primary\b/);
    expect(html).not.toMatch(RETIRED_GOLD);
  });
  it("header uses the flat sand bar, btn-sand and a gold language switch; data-storefront scopes the layout root", () => {
    const l = src("src/app/(store)/layout.tsx");
    expect(l).toMatch(/\bglass-sand-bar\b/);
    expect(l).toMatch(/\bbtn-sand\b/);
    expect(l).toMatch(/data-storefront\b/);
    expect(l).not.toMatch(RETIRED_GOLD);
    const sw = renderToStaticMarkup(createElement(LangSwitch, { lang: "en" }));
    expect(sw).toContain('data-testid="lang-switch"');
    expect(sw).toMatch(/class="[^"]*\bbtn-sand-ghost\b/);
    expect(sw).toMatch(/font-semibold text-accent-hover[^>]*>EN</);
    expect(sw).toContain("عربي");
    expect(sw).not.toMatch(RETIRED_GOLD);
  });
  it("showcase rows and plans strip custom card are covered (no opaque fills, btn-primary is gold)", () => {
    expect(src("src/components/storefront/network-showcase.tsx")).not.toMatch(/bg-\[#0a0a0c\]/);
    expect(src("src/components/storefront/plans-strip.tsx")).toMatch(/"btn-primary mt-6/);
  });
});

describe("add funds modal", () => {
  it("hint says Tap, not Tick", () => {
    const c = src("src/components/wallet/bank-topup-card.tsx");
    // The hint copy lives in the i18n dictionary (the card renders it via translate()).
    expect(c).toContain('"topup.hint.bank"');
    for (const k of ["topup.hint.bank", "topup.hint.discord"]) {
      expect(DICT[k].en).toContain("Tap “Ask in ticket”");
      expect(DICT[k].en).not.toContain("Tick “");
    }
  });
  it("focus is gold and important so it beats the global white outline and .input ring", () => {
    for (const t of ["focus:border-accent-primary!", "focus:ring-accent-fg!", "focus-visible:outline-accent-fg!"]) expect(TOPUP_FOCUS_CLASS).toContain(t);
    expect(TOPUP_FOCUS_CLASS).not.toMatch(/white/);
    const c = src("src/components/wallet/bank-topup-card.tsx");
    expect(c).toContain('cn("input num", TOPUP_FOCUS_CLASS)');
    // buttons: keyboard-only focus styling, no important border colour so the selected state keeps its border
    expect(TOPUP_BUTTON_FOCUS_CLASS).toContain("focus-visible:ring-2");
    expect(TOPUP_BUTTON_FOCUS_CLASS).toContain("focus-visible:outline-accent-fg!");
    expect(TOPUP_BUTTON_FOCUS_CLASS).not.toMatch(/(^|\s)focus:/);
    expect(TOPUP_BUTTON_FOCUS_CLASS).not.toMatch(/border/);
    expect(c.match(/TOPUP_BUTTON_FOCUS_CLASS,/g)).toHaveLength(2);
    expect(src("src/app/globals.css")).toContain("focus:border-accent-primary focus:ring-1 focus:ring-accent-fg/40"); // global .input focus is gold
    expect(`${TOPUP_FOCUS_CLASS} ${TOPUP_BUTTON_FOCUS_CLASS}`).not.toMatch(RETIRED_GOLD);
  });
  it("panel and backdrop are flat, unblurred and not purple", () => {
    expect(TOPUP_MODAL_PANEL_CLASS).not.toContain("backdrop-blur");
    expect(TOPUP_MODAL_BACKDROP_CLASS).not.toContain("backdrop-blur");
    expect(TOPUP_MODAL_PANEL_CLASS).toContain("bg-bg-surface");
    expect(`${TOPUP_MODAL_PANEL_CLASS} ${TOPUP_MODAL_BACKDROP_CLASS}`).not.toMatch(RETIRED_GOLD);
  });
});

describe("checkout full message", () => {
  it("never prints used/0 and keeps the ratio when a limit exists", () => {
    expect(fullSpotsMessage({ used: 2, max: 0 })).toBe("Currently full. Join the waitlist and we'll email you.");
    expect(fullSpotsMessage({ used: 2, max: 0 })).not.toMatch(/\/\s*0|occupied/);
    expect(fullSpotsMessage({ used: 1, max: 1 })).toBe("Currently full (1/1 occupied). Join the waitlist and we'll email you.");
    expect(fullSpotsMessage({ used: 1, max: 1 })).not.toContain("0 hosting spots");
  });
});
