import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");

type Rgb = [number, number, number];
const lin = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = ([r, g, b]: Rgb) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const blend = (fg: Rgb, a: number, bg: Rgb): Rgb => [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)) as Rgb;
const ratio = (fg: Rgb, bg: Rgb) => {
  const [a, b] = [lum(fg), lum(bg)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;

const LIFT = hex("#9a9aa4");
const WHITE: Rgb = [255, 255, 255];

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|css)$/.test(n) ? [p] : [];
  });
}

describe("app-shell scoped contrast lift", () => {
  const css = read("src/app/globals.css");

  it("globals.css scopes the lift to [data-app] with the hover guard", () => {
    expect(css).toContain('[data-app] .text-zinc-500:not(:hover):not([data-contrast="keep"])');
    expect(css).toContain('[data-app] .text-zinc-600:not(:hover):not([data-contrast="keep"])');
    expect(css).toContain("{ color: #9a9aa4; }");
    expect(css).toContain("[data-app] .placeholder\\:text-zinc-500::placeholder { color: #9a9aa4; }");
  });

  it("ticket status badges no longer use text-white/45", () => {
    expect(read("src/components/ui/status.tsx")).not.toContain("text-white/45");
  });

  it("#9a9aa4 reaches 4.5:1 on every neutral surface and stays dimmer than zinc-400", () => {
    const surfaces: Record<string, Rgb> = {
      body: hex("#08080a"),
      surface: hex("#0e0e11"),
      surface2: hex("#131316"),
      cardOnSurface2: blend(WHITE, 0.04, hex("#131316")),
      rowHover: hex("#1f1f23"),
      buttonHover: blend(WHITE, 0.1, hex("#131316")),
    };
    for (const [name, bg] of Object.entries(surfaces)) expect(ratio(LIFT, bg), name).toBeGreaterThanOrEqual(4.5);
    expect(lum(LIFT)).toBeLessThan(lum(hex("#a1a1aa")));
  });

  it("only AppShell and ServerPanel roots carry data-app", () => {
    expect(read("src/components/app-shell.tsx")).toMatch(/<div className="flex min-h-screen" data-app="">/);
    expect(read("src/components/panel/server-panel.tsx")).toMatch(/<div className="min-h-screen bg-canvas text-text-primary" data-app="">/);
    for (const f of ["src/app/dashboard/layout.tsx", "src/app/dashboard/receipts/[txId]/page.tsx", "src/app/layout.tsx"]) {
      expect(read(f), f).not.toContain("data-app");
    }
  });

  it("storefront and auth trees never contain data-app", () => {
    const files = ["src/app/(store)", "src/app/(auth)", "src/app/storefront", "src/app/demo", "src/components/storefront"].flatMap(walk);
    for (const f of files) expect(read(f), f).not.toContain("data-app");
  });

  it("the demo wears the real panel's app scope in exactly one place (its root), through the same provider", () => {
    // /demo is a copy of the server panel (neutral colours, lifted helper text), not a storefront page
    const files = walk("src/components/demo");
    expect(files.filter((f) => read(f).includes("data-app"))).toEqual([expect.stringMatching(/demo-panel\.tsx$/)]);
    const panel = read("src/components/demo/demo-panel.tsx");
    expect(panel).toMatch(/<div className="min-h-screen bg-bg-canvas text-text-primary"[^>]*data-app="">/);
    expect(panel).toContain("<AppScopeProvider>");
    expect(panel).not.toContain("data-storefront");
  });

  it("Modal and Drawer scope via context only, never with storefront", () => {
    const src = read("src/components/ui/primitives.tsx");
    expect(src).toContain("useAppScope() && !storefront");
    expect(src).toContain('data-app={appScope ? "" : undefined}');
    expect(src).not.toMatch(/data-app=""/);
    expect(read("src/components/ui/app-scope.tsx")).toContain("createContext(false)");
    expect(read("src/components/app-shell.tsx")).toContain("<AppScopeProvider>");
    expect(read("src/components/panel/server-panel.tsx")).toContain("<AppScopeProvider>");
  });

  it("disabled plugin icon and decorative separator opt out", () => {
    expect(read("src/components/panel/plugins.tsx")).toContain('data-contrast={f.enabled ? undefined : "keep"}');
    expect(read("src/components/panel/header.tsx")).toContain('className="text-text-muted" data-contrast="keep" aria-hidden');
  });

  it("shared pinned files keep their zinc classes (the scoped CSS lifts them)", () => {
    for (const f of ["src/components/ui/primitives.tsx", "src/components/global-chrome.tsx"]) {
      expect(read(f), f).toMatch(/text-zinc-[56]00/);
      expect(read(f), f).not.toContain("sf:text-zinc-400");
    }
  });
});
