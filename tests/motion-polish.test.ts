import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { CountUp, countUpText } from "@/components/ui/count-up";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const css = read("src/app/globals.css");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

const MOTION_START = css.indexOf("/* ══ Motion layer");
const GLASS_START = css.indexOf("/* @lg-glass:start */");
const GLASS_END = css.indexOf("/* @lg-glass:end */");
const motionSrc = css.slice(MOTION_START, GLASS_START);
const motion = strip(motionSrc);
const glass = strip(css.slice(GLASS_START, GLASS_END));
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const LAYOUT_PROPS = /(?:^|[;{\s])(height|min-height|max-height|width|margin[\w-]*|padding[\w-]*|top|left|right|bottom|inset)\s*:/;

/** The body of the one `@media (prefers-reduced-motion: no-preference)` block that wraps the motion layer. */
function noPreferenceBody(): string {
  const open = motion.indexOf("@media (prefers-reduced-motion: no-preference) {");
  expect(open).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = motion.indexOf("{", open); i < motion.length; i++) {
    if (motion[i] === "{") depth++;
    else if (motion[i] === "}" && --depth === 0) return motion.slice(motion.indexOf("{", open) + 1, i);
  }
  throw new Error("unbalanced motion block");
}

describe("motion layer", () => {
  it("exists and is balanced", () => {
    expect(MOTION_START).toBeGreaterThan(0);
    expect(GLASS_START).toBeGreaterThan(MOTION_START);
    noPreferenceBody();
  });

  it("every new keyframe, animation and transition sits inside prefers-reduced-motion: no-preference", () => {
    const inside = noPreferenceBody();
    const outside = motion.replace(inside, "");
    expect(outside).not.toMatch(/@keyframes|animation|transition/);
    expect([...inside.matchAll(/@keyframes (mo-[\w-]+)/g)].length).toBeGreaterThanOrEqual(8);
  });

  it("keyframes animate only transform and opacity", () => {
    const inside = noPreferenceBody();
    const frames = [...inside.matchAll(/@keyframes mo-[\w-]+ \{((?:[^{}]|\{[^{}]*\})*)\}/g)];
    expect(frames.length).toBeGreaterThan(0);
    for (const f of frames) {
      for (const decl of f[1].matchAll(/\{([^{}]*)\}/g)) {
        for (const prop of decl[1].split(";").map((d) => d.split(":")[0].trim()).filter(Boolean)) expect(["opacity", "transform"], `${f[0].slice(0, 30)} ${prop}`).toContain(prop);
      }
    }
  });

  it("transitions never touch layout properties (width is allowed on the sliding rail / tool-tab .pill-slide only)", () => {
    for (const m of motion.matchAll(/transition(?:-property)?\s*:\s*([^;]+);/g)) {
      expect(m[1], m[0]).not.toMatch(/\b(height|margin|padding|top|left|right|bottom|inset)\b/);
    }
    const nonPill = [...motion.matchAll(/([^{}]+)\{([^{}]*transition[^{}]*)\}/g)].filter((m) => !/pill-slide/.test(m[1]));
    for (const m of nonPill) expect(m[2], m[1]).not.toMatch(/transition[^;]*\bwidth\b/);
    // no rule inside the motion layer sets a layout property; the skeleton gloss band is absolutely positioned inside its own box. Colour transitions (background-color, border-color, color) are allowed for hover feedback
    const rules = [...noPreferenceBody().matchAll(/([^{}@]+)\{([^{}]*)\}/g)].filter((m) => !/skeleton/.test(m[1]));
    for (const m of rules) expect(m[2], m[1]).not.toMatch(LAYOUT_PROPS);
  });

  it("uses the shared easing curve; overshoot exists only inside the --spring token; durations stay within 90-260ms, 460ms only on var(--spring) rules (infinite loops excepted)", () => {
    const inside = noPreferenceBody();
    expect(inside).toContain(EASE);
    const withoutSpringToken = inside.replace(/--spring:[^;]*;/g, "");
    expect(withoutSpringToken).not.toMatch(/cubic-bezier\([^)]*,\s*(?:1\.\d*[1-9]|[2-9])/);
    expect(inside).toMatch(/--spring: cubic-bezier\(0\.34, 1\.56, 0\.64, 1\)/);
    expect(inside).toMatch(/@supports \(transition-timing-function: linear\(0, 1\)\)[\s\S]*--spring: linear\(/);
    // entrances and feedback stay within 90-260ms; only a rule that uses var(--spring) may run up to 460ms
    for (const rule of inside.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      const max = rule[2].includes("var(--spring)") ? 460 : 260;
      for (const m of rule[2].matchAll(/(?:animation|transition)(?:-duration)?\s*:\s*([^;]+);/g)) {
        if (/infinite/.test(m[1])) continue;
        for (const d of m[1].matchAll(/(?<![\w.-])(\d+)ms/g)) {
          const ms = Number(d[1]);
          expect(ms, m[0]).toBeGreaterThanOrEqual(90);
          expect(ms, `${rule[1].trim()} ${m[0]}`).toBeLessThanOrEqual(max);
        }
        expect(m[0]).not.toMatch(/\bbounce\b/);
      }
    }
  });

  it("only the shimmer and the starting/pending dot loop, and the shimmer is transform-based", () => {
    const inside = noPreferenceBody();
    const loops = [...inside.matchAll(/animation:\s*([\w-]+)[^;]*infinite/g)].map((m) => m[1]).sort();
    expect(loops).toEqual(["mo-dot", "mo-shimmer"]);
    expect(inside).toMatch(/@keyframes mo-shimmer \{[^}]*transform: translateX/);
  });

  it("press and hover feedback: translateY(-1px) lift, squash press then spring release, guarded against disabled", () => {
    expect(motion).toContain("translateY(-1px)");
    expect(motion).toContain("scale(0.95, 0.93)");
    expect(motion).toMatch(/\.glass-switch-thumb \{ transition: transform 420ms var\(--spring\)/);
    expect(motion).toMatch(/\[data-slider-thumb\] \{ transition: transform 420ms var\(--spring\)/);
    expect(motion).toMatch(/@media \(hover: hover\) and \(pointer: fine\)/);
    expect(motion).toMatch(/\.btn:active:not\(:disabled\)/);
  });

  it("enter-only: no exit animations that could delay unmounting", () => {
    expect(motion).not.toMatch(/@keyframes mo-[\w-]*(out|exit|leave|close)/);
    expect(read("src/components/ui/primitives.tsx")).toMatch(/if \(!open \|\| !mounted\) return null;/); // Modal unmounts immediately
    expect(read("src/components/storefront/mobile-menu.tsx")).toContain("{open && mounted &&");
  });

  it("the existing reduced-motion block still switches the old entrance animations off", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.glass-backdrop, \.glass-sheet[^}]*animation: none !important/);
  });
});

describe("liquid glass", () => {
  const classes = ["lg-surface", "lg-sheet", "lg-bar", "lg-pill"];
  it("defines the four utilities with a deep 16-28px blur, saturate and a violet top-edge hairline", () => {
    for (const c of classes) expect(glass).toMatch(new RegExp(`\\.${c}\\b`));
    const blurs = [...glass.matchAll(/(?<!-webkit-)backdrop-filter:\s*blur\((\d+)px\) saturate\(1\.[678]\)/g)].map((m) => Number(m[1]));
    expect(blurs.length).toBe(4);
    for (const b of blurs) {
      expect(b).toBeGreaterThanOrEqual(16);
      expect(b).toBeLessThanOrEqual(28);
    }
    expect(glass).toContain("inset 0 0 0 1px rgba(167, 139, 250, 0.07)");
    // lightningcss emits only the -webkit- form when the unprefixed line comes first, so the prefixed line must come FIRST in every blur rule
    for (const m of glass.matchAll(/(?<!-webkit-)backdrop-filter:\s*blur\(\d+px\) saturate/g)) expect(glass.slice(0, m.index).trimEnd().split(";").at(-2)!, "prefixed line first").toMatch(/^\s*-webkit-backdrop-filter: blur/);
    expect((glass.match(/-webkit-backdrop-filter/g) ?? []).length).toBeGreaterThanOrEqual(5); // pair for every rule + reduced-transparency none
  });
  it("has the solid fallbacks: unsupported backdrop-filter and prefers-reduced-transparency", () => {
    // fallbacks restore the pre-glass surface colours: sheets and the app-shell bar were bg-elevated, the storefront bar bg-canvas, everything else bg-surface
    for (const head of ["@supports not \\(\\(backdrop-filter: blur\\(1px\\)\\) or \\(-webkit-backdrop-filter: blur\\(1px\\)\\)\\)", "@media \\(prefers-reduced-transparency: reduce\\)"]) {
      const block = new RegExp(`${head} \\{([\\s\\S]*?)\\n\\}`).exec(glass)?.[1] ?? "";
      expect(block, head).toMatch(/\.lg-surface, \.lg-bar, \.lg-pill \{ background: var\(--bg-surface\);[^}]*none !important/);
      expect(block, head).toMatch(/\.lg-sheet, \.lg-bar--elevated \{ background: var\(--bg-elevated\);/);
      expect(block, head).toMatch(/\.lg-bar--canvas \{ background: var\(--bg-canvas\);/);
    }
    expect(read("src/app/(store)/layout.tsx")).toContain("lg-bar lg-bar--canvas");
    expect(read("src/components/app-shell.tsx")).toContain("lg-bar lg-bar--elevated");
    expect(glass).toMatch(/@supports not[^{]*\{[^}]*backdrop-filter: none !important/);
  });
  it("text stays >= 4.5:1 over the darkest and the brightest content behind the translucent fill", () => {
    const lum = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: number[], b: number[]) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const over = (alpha: number, under: number[]) => [17, 21, 27].map((v, i) => v * alpha + under[i] * (1 - alpha));
    const primary = [0xf3, 0xf4, 0xf6];
    const secondary = [0x9c, 0xa3, 0xaf];
    const alphas = [...glass.matchAll(/\.(lg-[a-z]+) \{ background:[^;]*rgba\(17, 21, 27, ([\d.]+)\)/g)].map((m) => ({ name: m[1], a: Number(m[2]) }));
    expect(alphas.map((x) => x.name).sort()).toEqual([...classes].sort());
    for (const { name, a } of alphas) {
      for (const under of [[9, 11, 14], [255, 255, 255]]) {
        expect(ratio(primary, over(a, under)), `${name} primary over ${under}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(ratio(secondary, over(a, [9, 11, 14])), `${name} secondary over canvas`).toBeGreaterThanOrEqual(4.5);
    }
    // text-heavy sheets (drawers, menu, palettes, toasts) are opaque enough for secondary text even over pure white
    const sheet = alphas.find((x) => x.name === "lg-sheet")!;
    expect(ratio(secondary, over(sheet.a, [255, 255, 255]))).toBeGreaterThanOrEqual(3.5);
  });
  it("is used only on floating chrome and never on money or content surfaces", () => {
    const used = (p: string) => /\blg-(?:surface|sheet|bar|pill)\b/.test(read(p));
    for (const p of ["src/components/app-shell.tsx", "src/components/panel/header.tsx", "src/app/(store)/layout.tsx", "src/components/storefront/mobile-menu.tsx", "src/components/ui/toast.tsx", "src/components/global-chrome.tsx", "src/components/panel/command-palette.tsx"]) expect(used(p), p).toBe(true);
    for (const p of ["src/components/wallet/bank-topup-card.tsx", "src/components/wallet/topup-modal.tsx", "src/components/panel/console-pro.tsx"]) expect(used(p), p).toBe(false);
    expect(read("src/components/ui/primitives.tsx")).not.toMatch(/MODAL_PANEL_CLASS = "[^"]*lg-/);
  });
});

describe("count-up", () => {
  it("scales the first number and keeps currency, grouping and decimals; the end state is the exact original", () => {
    expect(countUpText("QAR 1,234.50", 0)).toBe("QAR 0.00");
    expect(countUpText("QAR 1,234.50", 1)).toBe("QAR 1,234.50");
    expect(countUpText("12", 0.5)).toMatch(/^\d+$/);
    expect(countUpText("Hidden", 0.3)).toBe("Hidden");
    expect(countUpText("5,000", 0.5)).toMatch(/^\d{1,2},\d{3}$|^\d{1,3}$/);
  });
  it("renders the exact final value on the server (no hydration mismatch) with tabular numbers", () => {
    const html = renderToString(createElement(CountUp, { id: "mrr", value: "QAR 1,234.50" }));
    expect(html).toContain("QAR 1,234.50");
    expect(html).toContain('data-countup="mrr"');
    expect(html).toMatch(/class="num tabular-nums"/);
    expect(renderToString(createElement(CountUp, { id: "t", value: "0" }))).toContain(">0<");
  });
  it("countUpText edge cases: negatives, grouping and decimals at half progress, identity at the end", () => {
    expect(countUpText("-5", 0.5)).toMatch(/^-\d$/);
    expect(countUpText("-5", 0)).toBe("-0");
    const half = countUpText("1,234.50", 0.5);
    expect(half).toMatch(/^\d{1,3}(,\d{3})*\.\d{2}$/);
    expect(half).toBe("1,080.19");
    for (const s of ["1,234.50", "QAR 99", "-5", "7"]) expect(countUpText(s, 1)).toBe(s);
    expect(countUpText("1,234.50", 2)).toBe("1,234.50");
  });
  it("plays once per mount: client-only, guarded by a module-level Set, skipped under reduced motion, final value on the server", () => {
    const src = read("src/components/ui/count-up.tsx");
    expect(src).toContain("const PLAYED = new Set<string>()");
    expect(src).toContain("PLAYED.has(id)");
    expect(src).toContain("prefers-reduced-motion: reduce");
    expect(src).toContain("useState<string | null>(null)"); // first render (server and hydration) shows `value`
    expect(src).toContain("shown ?? value");
    expect(src).toMatch(/\[\]\);\s*\n\s*\n?\s*return <span/); // effect has an empty dependency list: value refreshes never replay it
    expect(src).toMatch(/DURATION_MS = (1[2-9]\d|2[0-5]\d|260);/);
    expect(src).toContain("useSyncExternalStore(subscribeNever, () => false, () => true)"); // server snapshot (true) while hydrating server HTML, client snapshot (false) on a fresh mount
    expect(src).toContain("if (hydrating) {"); // hydrating: keep the SSR value, mark played
    expect(src).not.toMatch(/setTimeout|markHydrated/);
    expect(read("src/components/pwa.tsx")).not.toContain("markHydrated");
    expect(src).toContain("tabular-nums");
    expect(read("src/components/admin/command-center.tsx")).toContain("<CountUp id={id} value={k.value} />");
  });
});

describe("server panel", () => {
  it("the panel pane, banners, power buttons and rail drawer opt into the motion classes", () => {
    const panel = read("src/components/panel/server-panel.tsx");
    expect(panel).toContain('className="tab-pane min-w-0 space-y-5"');
    expect(panel).toContain("rail-in");
    for (const f of ["crash-banner", "grace-banner", "diagnose-card"]) expect(read(`src/components/panel/${f}.tsx`)).toContain("banner-in");
    expect(read("src/components/panel/header.tsx")).toMatch(/powerBtn = "press /);
  });
  it("incoming console log lines are never animated", () => {
    const consoleSrc = read("src/components/panel/console-pro.tsx");
    const classes = [...consoleSrc.matchAll(/(?:fade-in|stagger-in|modal-in|page-in|tab-pane|animate-[\w-]+|banner-in|rise|menu-in)/g)].map((m) => m[0]);
    expect(classes.every((c) => c === "banner-in" || c === "animate-spin")).toBe(true);
    expect(motion).not.toMatch(/log-line|console-line|data-testid="console/);
  });
  it("only STARTING / INSTALLING / PENDING dots pulse", () => {
    const status = read("src/components/ui/status.tsx");
    expect(status).toContain('const pulse = status === "STARTING" || status === "INSTALLING" || status === "PENDING"');
    expect(status).not.toContain("animate-pulse");
  });
});

describe("panel stacking", () => {
  it("the server-switcher popover sits above the sticky z-30 glass header and below modals (z-50), the drawer and toasts", () => {
    const src = read("src/components/panel/server-crumbs.tsx");
    expect(src).toMatch(/role="listbox" className="absolute start-0 top-full z-40 /);
    expect(read("src/components/panel/header.tsx")).toContain("lg-bar sticky top-0 z-30");
  });
});
