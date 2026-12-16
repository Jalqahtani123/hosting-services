import { describe, expect, it } from "vitest";
import { localizeSections, translate, DICT } from "@/lib/i18n-dict";
import { defaultSectionProps } from "@/lib/sections";
import { makeReferralCode, normalizeReferralCode } from "@/lib/referral-code";

describe("storefront i18n", () => {
  it("translates with variables and falls back to the key", () => {
    expect(translate("ar", "cap.open", { open: 1, max: 3 })).toBe("1 من 3 أماكن استضافة متاحة");
    expect(translate("en", "cap.open", { open: 1, max: 3 })).toBe("1 / 3 Hosting Spots Open");
    expect(translate("ar", "no.such.key")).toBe("no.such.key");
  });
  it("has an Arabic string for every key", () => {
    for (const [k, v] of Object.entries(DICT)) expect(v.ar.trim(), k).not.toBe("");
  });
  it("localizes sections: admin Arabic > default Arabic > English, keeping links", () => {
    const sections = [
      { id: "a", type: "HeroBanner", visible: true, props: { title: "Lag-free Minecraft hosting, built for PvP.", ctaHref: "/configure", ctaText: "Build Custom Server" } as Record<string, unknown> },
      { id: "b", type: "FaqAccordion", visible: true, props: { title: "Frequently asked questions", items: defaultSectionProps("FaqAccordion").items } as Record<string, unknown> },
    ];
    const ar = localizeSections(sections, { a: { title: "عنوان مخصص", ctaText: "" } }, "ar");
    expect(ar[0].props.title).toBe("عنوان مخصص");
    expect(ar[0].props.ctaText).toBe("اصنع سيرفرك"); // the hero's primary button default is now "Build Custom Server"
    expect(ar[0].props.ctaHref).toBe("/configure");
    expect((ar[1].props.items as { q: string }[])[0].q).toBe("كيف أدفع؟");
    expect(localizeSections(sections, {}, "en")).toBe(sections);
  });
});

describe("referral codes", () => {
  it("makes unambiguous codes and normalizes input", () => {
    const c = makeReferralCode();
    expect(c).toMatch(/^[A-HJ-NP-Z2-9]{7}$/);
    expect(normalizeReferralCode(" ab12cd ")).toBe("AB12CD");
    expect(normalizeReferralCode("bad code!")).toBeNull();
    expect(normalizeReferralCode(undefined)).toBeNull();
  });
});
