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
    expect(html).toContain("pill-violet");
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
const CANVAS = hex("#08080a");
const LIGHTEST = hex("#2a1d4a"); // brightest realistic backdrop behind the glass: hero glow plus a bright console line
const TEXT = hex("#f5f5f7");

describe("violet glass contrast (>= 4.5:1, translucent fills composited over canvas and the lightest backdrop)", () => {
  for (const [name, back] of [["canvas", CANVAS], ["lightest", LIGHTEST]] as const) {
    it(`btn-violet rest and hover over ${name}`, () => {
      // worst case = the lighter gradient stop
      expect(ratio(TEXT, comp(comp([139, 92, 246, 0.66], back), back))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(TEXT, comp([139, 92, 246, 0.8], back))).toBeGreaterThanOrEqual(4.5);
    });
    it(`language switch and pill text over ${name}`, () => {
      const ghost = comp([139, 92, 246, 0.2], back); // hover state of btn-violet-ghost
      expect(ratio(comp([196, 181, 253, 0.85], ghost), ghost)).toBeGreaterThanOrEqual(4.5); // inactive language
      expect(ratio(hex("#ede9fe"), ghost)).toBeGreaterThanOrEqual(4.5); // active language
      const pill = comp([139, 92, 246, 0.16], back);
      expect(ratio(hex("#f4f4f5"), pill)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(hex("#a1a1aa"), comp([12, 8, 22, 0.55], comp([139, 92, 246, 0.1], back)))).toBeGreaterThanOrEqual(4.5); // zinc-400 hint on a trust-badge cell
      expect(ratio(hex("#fecaca"), comp([239, 68, 68, 0.16], back))).toBeGreaterThanOrEqual(4.5); // danger pill
    });
  }
  it("solid fallbacks keep contrast", () => {
    expect(ratio(TEXT, hex("#6d28d9"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(TEXT, hex("#7c3aed"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex("#a1a1aa"), [24, 17, 43, 1])).toBeGreaterThanOrEqual(4.5);
  });
  it("top-up focus outline is >= 3:1 against the modal glass", () => {
    const panel = comp([15, 11, 26, 0.5], CANVAS);
    expect(ratio(comp([196, 181, 253, 0.6], panel), panel)).toBeGreaterThanOrEqual(3);
  });
});

describe("globals.css violet glass", () => {
  const css = src("src/app/globals.css");
  const classes = [".glass-violet", ".pill-violet", ".glass-violet-bar", ".btn-violet", ".btn-violet-ghost"];
  it("every rule that sets backdrop-filter lists -webkit-backdrop-filter first", () => {
    for (const c of classes) {
      const body = css.match(new RegExp(`^\\${c} \\{([^}]*)\\}`, "m"))?.[1] ?? "";
      expect(body, c).toMatch(/-webkit-backdrop-filter:[^;]+;\s*backdrop-filter:/);
    }
  });
  it("has solid fallbacks for every class in @supports-not and prefers-reduced-transparency", () => {
    const supports = css.slice(css.indexOf("@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {\n  .glass-violet"));
    const supportsBlock = supports.slice(0, supports.indexOf("\n}\n"));
    const rtBlock = css.slice(css.indexOf("@media (prefers-reduced-transparency: reduce) {\n  .glass-violet"));
    const rt = rtBlock.slice(0, rtBlock.indexOf("\n}\n"));
    expect(supportsBlock.length).toBeGreaterThan(0);
    expect(rt.length).toBeGreaterThan(0);
    for (const c of [...classes, ".topup-glass-panel", ".topup-glass-backdrop"]) {
      expect(supportsBlock, c).toContain(`${c} {`);
      expect(rt, c).toContain(`${c} {`);
    }
    for (const c of [".glass-violet", ".pill-violet", ".glass-violet-bar", ".btn-violet", ".btn-violet-ghost"]) {
      expect(rt.match(new RegExp(`\\${c} \\{[^}]*-webkit-backdrop-filter: blur\\(0px\\); backdrop-filter: blur\\(0px\\)`)), c).not.toBeNull();
    }
    // top-up fallbacks must come after .glass-sheet / .glass-backdrop (same specificity, later wins)
    expect(supportsBlock.indexOf(".topup-glass-panel")).toBeGreaterThan(supportsBlock.indexOf(".glass-elevated, .glass-sheet"));
    expect(rt.indexOf(".topup-glass-panel")).toBeGreaterThan(rt.indexOf(".glass-elevated, .glass-sheet"));
  });
  it("reduced transparency never uses the unprefixed none (the minifier drops it); blur(0px) keeps both properties", () => {
    expect(css).not.toMatch(/backdrop-filter: none/);
    expect(css).toContain("-webkit-backdrop-filter: blur(0px); backdrop-filter: blur(0px);");
  });
  it("scopes a violet btn-primary to the storefront with unlayered rules and solid fallbacks", () => {
    expect(css).toMatch(/\[data-storefront\] \.btn-primary \{[^}]*-webkit-backdrop-filter: blur\(12px\)[^}]*;\s*backdrop-filter: blur\(12px\)[^}]*color: #f5f5f7/);
    expect(css).toContain("[data-storefront] .btn-primary:hover:not(:disabled)");
    expect(css).toContain("[data-storefront] .btn-primary:disabled");
    expect(css).toContain('[data-storefront] .btn-primary[aria-disabled="true"] { cursor: not-allowed; opacity: 0.5; filter: none; }');
    expect(css).toContain("[data-storefront] .btn-primary:focus-visible");
    expect(css.match(/\[data-storefront\] \.btn-primary \{ background: #6d28d9;/g)).toHaveLength(2);
    expect(css.match(/\[data-storefront\] \.btn-primary:hover:not\(:disabled\):not\(\[aria-disabled="true"\]\) \{ background: #7c3aed; \}/g)).toHaveLength(2);
    expect(src("src/app/(store)/layout.tsx")).toMatch(/<div[^>]*\bdata-storefront\b/);
  });
  it("hover brightening is guarded against disabled buttons everywhere", () => {
    expect(css).not.toMatch(/\.btn-violet(-ghost)?:hover \{/);
    expect(css.match(/\.btn-violet(-ghost)?:hover:not\(:disabled\):not\(\[aria-disabled="true"\]\)/g)).toHaveLength(6);
    expect(css).toContain('.btn-violet[aria-disabled="true"], .btn-violet-ghost[aria-disabled="true"] { cursor: not-allowed; opacity: 0.5; }');
  });
  it("keeps the dashboard/admin primitives untouched", () => {
    expect(css).toMatch(/@utility btn-primary \{\s*@apply btn bg-\[#f5f5f7\] text-\[#08080a\]/);
    expect(css).toContain("@utility card {\n    @apply rounded-xl border border-white/[0.08] bg-white/[0.03];");
  });
});

describe("landing wiring", () => {
  const hero = () => {
    const ctx = {
      settings: { homepageSections: [{ id: "h", type: "HeroBanner", visible: true, props: { title: "T", subtitle: "S", ctaText: "Build", ctaHref: "/configure", secondaryText: "Plans", secondaryHref: "/plans" } }], homepageSectionsAr: {}, currency: "QAR", discordInviteUrl: null },
      network: [],
      capacity: cap(),
      lang: "en",
    };
    return renderToStaticMarkup(createElement(StorefrontSections, ctx as never));
  };
  const classOf = (html: string, testid: string) => html.match(new RegExp(`<[^>]*data-testid="${testid}"[^>]*>`))?.[0] ?? "";
  it("hero renders violet glass panel and strip, an aria-hidden glow layer and violet CTAs", () => {
    const html = hero();
    expect(classOf(html, "hero-panel-preview")).toMatch(/class="[^"]*\bglass-violet\b/);
    expect(classOf(html, "trust-badges")).toMatch(/class="[^"]*\bglass-violet\b/);
    expect(classOf(html, "capacity-badge")).toMatch(/class="[^"]*\bpill-violet\b/);
    expect(html).toMatch(/<div aria-hidden="true" class="pointer-events-none absolute inset-0" style="[^"]*radial-gradient/);
    expect(html).toMatch(/<a[^>]*class="[^"]*\bbtn-violet\b[^"]*"[^>]*>Build</);
    expect(html).toMatch(/<a[^>]*class="[^"]*\bbtn-violet-ghost\b[^"]*"[^>]*>Plans</);
    expect(html).not.toMatch(/\bbtn-primary\b/);
    expect(html).not.toMatch(/bg-\[#0a0a0c\]|bg-\[#0c0c0f\]/);
  });
  it("header uses violet glass, btn-violet and a violet language switch; data-storefront scopes the layout root", () => {
    const l = src("src/app/(store)/layout.tsx");
    expect(l).toMatch(/\bglass-violet-bar\b/);
    expect(l).toMatch(/\bbtn-violet\b/);
    expect(l).toMatch(/data-storefront\b/);
    const sw = renderToStaticMarkup(createElement(LangSwitch, { lang: "en" }));
    expect(sw).toContain('data-testid="lang-switch"');
    expect(sw).toMatch(/class="[^"]*\bbtn-violet-ghost\b/);
    expect(sw).toMatch(/text-violet-100[^>]*>EN</);
    expect(sw).toContain("عربي");
  });
  it("showcase rows and plans strip custom card are covered (no opaque fills, btn-primary is scoped by data-storefront)", () => {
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
  it("focus is violet and important so it beats the global white outline and .input ring", () => {
    for (const t of ["focus:border-violet-300/50!", "focus:ring-violet-400/30!", "focus-visible:outline-violet-300/60!"]) expect(TOPUP_FOCUS_CLASS).toContain(t);
    expect(TOPUP_FOCUS_CLASS).not.toMatch(/white/);
    const c = src("src/components/wallet/bank-topup-card.tsx");
    expect(c).toContain('cn("input num", TOPUP_FOCUS_CLASS)');
    // buttons: keyboard-only focus styling, no important border colour so the selected state keeps its border
    expect(TOPUP_BUTTON_FOCUS_CLASS).toContain("focus-visible:ring-2");
    expect(TOPUP_BUTTON_FOCUS_CLASS).toContain("focus-visible:outline-violet-300/60!");
    expect(TOPUP_BUTTON_FOCUS_CLASS).not.toMatch(/(^|\s)focus:/);
    expect(TOPUP_BUTTON_FOCUS_CLASS).not.toMatch(/border/);
    expect(c.match(/TOPUP_BUTTON_FOCUS_CLASS,/g)).toHaveLength(2);
    expect(src("src/app/globals.css")).toContain("focus:border-white/30 focus:ring-2 focus:ring-white/15"); // global .input unchanged
  });
  it("panel and backdrop stay translucent violet glass", () => {
    expect(TOPUP_MODAL_PANEL_CLASS).toContain("backdrop-blur-xl");
    expect(TOPUP_MODAL_BACKDROP_CLASS).toContain("backdrop-blur-md");
    expect(TOPUP_MODAL_PANEL_CLASS).not.toMatch(/bg-(violet|purple|zinc-950)|bg-\[#111/);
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
