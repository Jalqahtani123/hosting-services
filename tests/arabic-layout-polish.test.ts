import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { LtrText } from "@/components/storefront/ltr-text";
import { describe, expect, it } from "vitest";
import { DICT } from "@/lib/i18n-dict";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

describe("arabic storefront layout polish (source pins)", () => {
  it("hides the HOSTING sub-label only in RTL below 400px (EN keeps it)", () => {
    const brand = read("src/components/brand.tsx");
    expect(brand).toContain("rtl:max-[400px]:hidden");
    expect(brand).not.toContain("min-[400px]:block");
  });
  it("hides the language-switch icon in RTL below 400px", () => {
    expect(read("src/components/storefront/lang-switch.tsx")).toContain("rtl:max-[400px]:hidden");
  });
  it("tightens the RTL header below 380px so the wordmark never collides with the actions", () => {
    const layout = read("src/app/(store)/layout.tsx");
    expect(layout).toContain("max-[380px]:px-3");
    expect(layout).toContain("btn-sand btn-sm whitespace-nowrap max-[400px]:px-2!");
    expect(layout).toContain("max-[380px]:px-2!");
    expect(read("src/components/storefront/lang-switch.tsx")).toContain("max-[380px]:px-2!");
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
  it("LtrText isolates unit like region (dir=auto), figures stay ltr, and only region is localised", () => {
    const html = renderToStaticMarkup(createElement(LtrText, { lang: "ar", k: "cfg.lim.per", vars: { price: "5 QAR", unit: "GB", total: "20 QAR" } }));
    expect(html).toContain('<bdi dir="auto">GB</bdi>');
    expect(html).toContain('<bdi dir="ltr" class="num">5 QAR</bdi>');
    expect(read("src/components/storefront/ltr-text.tsx")).toContain('part === "region" ? localizeRegion');
  });
});
