import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(n) ? [p] : [];
  });
}

describe("one balance per screen", () => {
  const hw = read("src/components/dashboard/header-wallet.tsx");
  it("the header wallet chip hides on Overview and on the Wallet page", () => {
    expect(hw).toContain('path === "/dashboard" || path === "/dashboard/wallet"');
    expect(hw).toContain("return null");
  });
  const board = read("src/components/dashboard/dashboard-board.tsx");
  it("Overview keeps the balance pill with Add funds, with no second balance tile", () => {
    expect(board).toContain('data-testid="wallet-pill"');
    expect(board).not.toContain('label: "Wallet balance"');
    expect(board).toMatch(/grid grid-cols-2 gap-3" data-testid="dashboard-summary"/);
  });
});

describe("referral card stats", () => {
  const src = read("src/components/wallet/referral-card.tsx");
  it("renders one divided definition list instead of three nested cards", () => {
    expect(src).toContain('<dl className="grid grid-cols-3');
    expect(src).toContain('data-testid="referral-stats"');
    expect(src).toContain('data-testid="referral-calculator"');
    expect(src).not.toMatch(/grid-cols-3[^"]*"[^>]*>\s*<div className="card-2/);
  });
});

describe("toast drag", () => {
  it("turns the spring transition off while a finger drags and restores it on release", () => {
    const t = read("src/components/ui/toast.tsx");
    expect(t).toContain('style.transition = "none"');
    expect(t).toContain('style.transition = ""');
  });
});

describe("accent is never used as small text colour", () => {
  it("no text-accent-primary or text-brand (the Rocket icon in deploy-server-card is exempt)", () => {
    const bad: string[] = [];
    for (const f of walk("src")) {
      const norm = f.replaceAll("\\", "/");
      for (const m of read(f).matchAll(/(?<![\w-])(?:[a-z0-9\[\]:&>*_-]+:)*text-(?:accent-primary|brand)(?![\w-])/g)) {
        if (norm === "src/components/admin/deploy-server-card.tsx") continue;
        bad.push(`${norm}: ${m[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it("keyboard focus rings use the readable --accent-fg", () => {
    const bad = walk("src").filter((f) => /focus(?:-visible)?:(?:ring|outline)-accent-primary/.test(read(f)));
    expect(bad).toEqual([]);
  });
});

describe("lg-sheet opacity floor", () => {
  it("text-heavy floating sheets (toasts, palettes, drawers, menu) keep an alpha of at least 0.88", () => {
    const css = read("src/app/globals.css");
    const m = /\.lg-sheet \{ background:[^;]*rgba\(17, 21, 27, ([\d.]+)\)/.exec(css);
    expect(Number(m?.[1])).toBeGreaterThanOrEqual(0.88);
  });
});
