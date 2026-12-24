import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSections } from "@/lib/sections";
import { localizeSections } from "@/lib/i18n-dict";

const hero = (props: Record<string, unknown>) => parseSections([{ id: "h", type: "HeroBanner", visible: true, props }])[0];

describe("legacy hero buttons", () => {
  it("rewrites an old label only while it still pairs with its old target", () => {
    const p = hero({ ctaText: "Build your server", ctaHref: "#plans", secondaryText: "See live network", secondaryHref: "#network" }).props;
    expect(p.ctaText).toBe("View Plans");
    expect(p.ctaHref).toBe("/plans");
    expect(p.secondaryText).toBe("Configure Server");
    expect(p.secondaryHref).toBe("/configure");
  });
  it("keeps custom text, and never only recapitalises", () => {
    const p = hero({ ctaText: "Build your server", ctaHref: "/store", secondaryText: "View plans", secondaryHref: "/plans" }).props;
    expect(p.ctaText).toBe("Build your server");
    expect(p.secondaryText).toBe("View plans");
  });
});

describe("Arabic hero pairing", () => {
  it("follows the English label, not the field position", () => {
    const s = hero({ ctaText: "Build your server", ctaHref: "#plans" });
    const ar = localizeSections([s], {}, "ar")[0].props;
    expect(ar.ctaText).toBe("عرض الباقات");
    expect(ar.ctaHref).toBe("/plans");
  });
  it("keeps custom English copy and only localises default copy", () => {
    const custom = hero({ title: "My own title", ctaText: "Join us", ctaHref: "/plans" });
    const ar = localizeSections([custom], {}, "ar")[0].props;
    expect(ar.title).toBe("My own title");
    expect(ar.ctaText).toBe("Join us");
    const def = localizeSections(parseSections(null), {}, "ar")[0].props;
    expect(def.ctaText).toBe("اضبط سيرفرك");
    expect(def.secondaryText).toBe("جرّب العرض المباشر");
  });
});

describe("hero actions honour admin fields", () => {
  const src = readFileSync("src/components/storefront/sections.tsx", "utf8");
  it("renders each button only when its text is set", () => {
    expect(src).toContain("{p.ctaText && (");
    expect(src).toContain("{p.secondaryText && (");
    expect(src).not.toContain("hero.configure");
    expect(hero({ ctaText: "" }).props.ctaText).toBe("");
  });
  it("defaults are Configure Server -> /configure and Try Live Demo -> /demo, with an Arabic pair", () => {
    const p = parseSections(null)[0].props;
    expect([p.ctaText, p.ctaHref, p.secondaryText, p.secondaryHref]).toEqual(["Configure Server", "/configure", "Try Live Demo", "/demo"]);
    const ar = localizeSections(parseSections(null), {}, "ar")[0].props;
    expect(ar.secondaryText).toBe("جرّب العرض المباشر");
    expect(ar.secondaryHref).toBe("/demo");
  });
  it("overrides survive", () => {
    const p = hero({ secondaryText: "Docs", secondaryHref: "/docs" }).props;
    expect([p.secondaryText, p.secondaryHref]).toEqual(["Docs", "/docs"]);
  });
  it("upgrades only the unedited old default pairs", () => {
    const old = hero({ ctaText: "Build Custom Server", ctaHref: "/configure", secondaryText: "View Plans", secondaryHref: "/plans" }).props;
    expect([old.ctaText, old.secondaryText, old.secondaryHref]).toEqual(["Configure Server", "Try Live Demo", "/demo"]);
    const edited = hero({ ctaText: "Build Custom Server", ctaHref: "/store", secondaryText: "View Plans", secondaryHref: "/pricing" }).props;
    expect([edited.ctaText, edited.secondaryText, edited.secondaryHref]).toEqual(["Build Custom Server", "View Plans", "/pricing"]);
  });
  it("parseSections is idempotent", () => {
    for (const props of [{ ctaText: "Build your server", ctaHref: "#plans", secondaryText: "See live network", secondaryHref: "#network" }, { ctaText: "Build Custom Server", ctaHref: "/configure", secondaryText: "View Plans", secondaryHref: "/plans" }, { ctaText: "", secondaryText: "" }]) {
      const once = parseSections([{ id: "h", type: "HeroBanner", visible: true, props }]);
      expect(parseSections(once)).toEqual(once);
    }
  });
});
