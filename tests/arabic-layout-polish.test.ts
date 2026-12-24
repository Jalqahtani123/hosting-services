import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DICT } from "@/lib/i18n-dict";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

describe("arabic storefront layout polish (source pins)", () => {
  it("hides the HOSTING sub-label on very narrow headers so the logo is never clipped", () => {
    expect(read("src/components/brand.tsx")).toContain("hidden truncate");
    expect(read("src/components/brand.tsx")).toContain("min-[400px]:block");
  });
  it("hides the language-switch icon in RTL below 400px", () => {
    expect(read("src/components/storefront/lang-switch.tsx")).toContain("rtl:max-[400px]:hidden");
  });
  it("data tables and the sticky column use logical alignment", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain("w-full text-start text-sm");
    expect(css).toContain("sticky start-0");
    expect(css).not.toMatch(/data-table \{[^}]*text-left/);
    expect(read("src/components/status/public-servers.tsx")).not.toMatch(/\btext-left\b/);
  });
  it("plan cards and the order summary isolate only numeric tokens, not whole Arabic lines", () => {
    const strip = read("src/components/storefront/plans-strip.tsx");
    expect(strip).not.toMatch(/<(?:div|dl)[^>]*dir="ltr"/);
    expect(strip).toContain('<bdi dir="ltr">{v}</bdi>');
    const wiz = read("src/components/order/order-wizard.tsx");
    expect(wiz).not.toMatch(/<ul[^>]*grid-cols-2[^>]*dir="ltr"/);
    expect(wiz).toContain('withLtr(tr("cfg.pkgPlayers"');
    const picker = read("src/components/order/ram-picker.tsx");
    expect(picker).toContain(`<bdi dir="auto">{r.qty} {limitUnit(lang, r.qty, r.unit)}</bdi>`);
    expect(picker).not.toMatch(/data-testid="summary-math" dir=/);
  });
  it("the players string keeps its placeholder in both languages", () => {
    expect(DICT["cfg.pkgPlayers"].en).toContain("{n}");
    expect(DICT["cfg.pkgPlayers"].ar).toContain("{n}");
  });
});
