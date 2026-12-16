import { describe, expect, it } from "vitest";
import { parseSections } from "@/lib/sections";
import { localizeSections } from "@/lib/i18n-dict";

const hero = (props: Record<string, unknown>) => parseSections([{ id: "h", type: "HeroBanner", visible: true, props }])[0];

describe("legacy hero buttons", () => {
  it("rewrites an old label only while it still pairs with its old target", () => {
    const p = hero({ ctaText: "Build your server", ctaHref: "#plans", secondaryText: "See live network", secondaryHref: "#network" }).props;
    expect(p.ctaText).toBe("View Plans");
    expect(p.ctaHref).toBe("/plans");
    expect(p.secondaryText).toBe("Build Custom Server");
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
    expect(def.ctaText).toBe("اصنع سيرفرك");
    expect(def.secondaryText).toBe("عرض الباقات");
  });
});
