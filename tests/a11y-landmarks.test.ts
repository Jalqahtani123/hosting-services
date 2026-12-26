import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";
import { DICT, translate } from "@/lib/i18n-dict";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe("landmarks and headings", () => {
  it("auth layout wraps pages in <main id=main> with a skip link", () => {
    const s = read("src/app/(auth)/layout.tsx");
    expect(s).toContain('<main id="main"');
    expect(s).toContain("data-storefront");
    expect(s).toContain("<SkipLink");
    expect(count(s, /id="main"/g)).toBe(1);
  });
  it("segment 404s inside the app shell use a div (no nested main) with one h1", () => {
    for (const f of ["src/app/admin/not-found.tsx", "src/app/dashboard/(main)/not-found.tsx"]) {
      const s = read(f);
      expect(s, f).not.toContain("<main");
      expect(count(s, /<h1\b/g), f).toBe(1);
      expect(s, f).toMatch(/Page not found|dash\.nf\.body/);
    }
  });
  it("plugin switch name is stable (does not flip with the checked state)", () => {
    const s = read("src/components/panel/plugins.tsx");
    expect(s).toContain("ariaLabel={f.name}");
    expect(s).not.toContain('"Disable"');
  });
  it("each page root has exactly one id=main and one <main", () => {
    for (const f of ["src/app/(store)/layout.tsx", "src/app/(auth)/layout.tsx", "src/components/app-shell.tsx", "src/components/panel/server-panel.tsx", "src/components/demo/demo-panel.tsx"]) {
      const s = read(f);
      expect(count(s, /id="main"/g), f).toBe(1);
      expect(count(s, /<main\b/g), f).toBe(1);
    }
  });
  it("404 has an h1, a main and its own title", () => {
    const s = read("src/app/not-found.tsx");
    expect(s).toContain("<h1");
    expect(s).toContain("<main");
    expect(s).toContain("dash.nf.title");
    expect(translate("en", "dash.nf.title")).toBe("Page not found");
  });
  it("/servers title is an h1", () => {
    const s = read("src/app/(store)/servers/page.tsx");
    expect(s).toContain('<h1 className="display text-2xl sm:text-3xl">');
    expect(s).not.toContain('<h2 className="display text-2xl sm:text-3xl">');
  });
  it("admin tickets list view has an h1", () => {
    expect(read("src/app/admin/tickets/page.tsx")).toContain('<h1 className="sr-only">Support desk</h1>');
  });
  it("hero downgrades to h2 inside the admin preview only", () => {
    const s = read("src/components/storefront/sections.tsx");
    expect(s).toContain('ctx.preview ? "h2" : "h1"');
    expect(s).not.toContain("<h1");
  });
  it("dashboard widget titles are h2 (no h1 -> h3 skip)", () => {
    const s = read("src/components/dashboard/dashboard-board.tsx");
    expect(s).toContain('<h2 className="flex-1 text-sm font-medium tracking-tight text-text-primary">{title}</h2>');
  });
  it("panel and demo are standalone pages: each has exactly one <main id=main> and a skip link", () => {
    for (const f of ["src/components/panel/server-panel.tsx", "src/components/demo/demo-panel.tsx"]) {
      const s = read(f);
      expect(count(s, /<main\b/g), f).toBe(1);
      expect(s, f).toContain('<main id="main" tabIndex={-1}');
      expect(s, f).toContain("<SkipLink");
      expect(s, f).toContain("focus:outline-none!");
    }
  });

  it("demo read-only card titled like its tab is not a second heading", () => {
    expect(read("src/components/demo/demo-readonly-tab.tsx")).toContain('tr(s.title) === tabTitle ? "div" : "h3"');
  });
});

describe("skip link", () => {
  const skip = read("src/components/skip-link.tsx");
  it("is a hidden-until-focused in-page link", () => {
    expect(skip).toContain('href="#main"');
    expect(skip).toContain("sr-only");
    expect(skip).toContain("focus:not-sr-only");
    expect(skip).toContain("focus:start-3");
    expect(skip).toContain("focus:z-[100]");
  });
  const trees: [string, string[]][] = [
    ["storefront layout", ["src/app/(store)/layout.tsx"]],
    ["app shell", ["src/components/app-shell.tsx"]],
    ["auth layout", ["src/app/(auth)/layout.tsx"]],
  ];
  for (const [name, files] of trees)
    it(`${name} renders the skip link first and has exactly one id=main target`, () => {
      const s = files.map(read).join("\n");
      expect(s).toContain("<SkipLink");
      expect(count(s, /id="main"/g)).toBe(1);
      expect(s).toContain('<main id="main" tabIndex={-1}');
      expect(count(s, /<main\b/g)).toBe(1);
    });
  it("storefront label is translated EN + AR", () => {
    expect(read("src/app/(store)/layout.tsx")).toContain('t(lang, "nav.skip")');
    expect(DICT["nav.skip"].en).toBe("Skip to content");
    expect(DICT["nav.skip"].ar).toBe("تخطَّ إلى المحتوى");
  });
});

describe("unnamed controls", () => {
  it("Toggle accepts ariaLabel and applies it to the switch", () => {
    const s = read("src/components/ui/primitives.tsx");
    expect(s).toContain("ariaLabel?: string");
    expect(s).toContain("aria-label={ariaLabel}");
  });
  it("OptimisticToggle passes ariaLabel through", () => {
    const s = read("src/components/ui/optimistic-toggle.tsx");
    expect(s).toContain("ariaLabel?: string");
    expect(s).toContain("{ label, ariaLabel } as ToggleName");
  });
  // Money code is out of scope for this change, so its unlabelled toggles are deliberately left untouched.
  const SKIPPED_MONEY = ["src/components/server/billing-panel.tsx", "src/components/admin/plan-formula.tsx"];
  it("every <Toggle>/<OptimisticToggle> without a label passes ariaLabel (except skipped money files)", () => {
    const files = execSync("grep -rlE '<(Optimistic)?Toggle\\b' src --include=*.tsx", { cwd: process.cwd() }).toString().trim().split("\n");
    const bad: string[] = [];
    for (const f of files) {
      if (SKIPPED_MONEY.includes(f)) continue;
      for (const m of read(f).matchAll(/<(?:Optimistic)?Toggle\b[\s\S]*?\/>/g)) {
        if (!/\blabel=|ariaLabel=|ToggleName/.test(m[0])) bad.push(`${f}: ${m[0].slice(0, 80)}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it("icon-only buttons have an aria-label", () => {
    expect(read("src/components/panel/schedule-builder.tsx")).toContain('aria-label={tr("panel.tools.sched.delAria", { name: t.name })}');
    expect(read("src/components/admin/preset-builder.tsx")).toContain('aria-label="Add property"');
    expect(read("src/components/server/subusers-panel.tsx")).toContain('aria-label={t("panel.tools.sub.removeAria", { email: u.email })}');
    const b = read("src/components/server/backups-panel.tsx");
    expect(b).toContain('aria-label={`${t("panel.backups.restore")} ${b.name}`}');
    expect(b).toContain('aria-label={`${t("panel.fm.delete")} ${b.name}`}');
  });
  it("admin plans sections are h2 (no h1 -> h3 skip) and the receipt has an h1", () => {
    const f = read("src/components/admin/plan-formula.tsx");
    expect(f).toContain('<h2 className="text-sm font-semibold text-text-primary">What customers can order</h2>');
    expect(f).toContain("Custom RAM slider formula &amp; limits</h2>");
    expect(read("src/app/dashboard/receipts/[txId]/page.tsx")).toMatch(/<h1 className="text-lg font-semibold">/);
  });
  it("policy pages do not repeat the footer's legal links", () => {
    expect(read("src/components/policy-page.tsx")).not.toContain("POLICY_LINKS");
    expect(read("src/components/policy-page.tsx")).not.toContain('aria-label="Policies"');
  });
});
