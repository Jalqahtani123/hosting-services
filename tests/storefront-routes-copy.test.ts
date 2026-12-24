import { describe, expect, it } from "vitest";
import { clientIp } from "@/lib/client-ip";
import { defaultHomepageSections, parseSections } from "@/lib/sections";
import { MISSING_CREDIT_FAQ, PAYMENT_PROOFS } from "@/lib/payment-proof";

const h = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });

describe("clientIp", () => {
  it("prefers CF-Connecting-IP, then the first X-Forwarded-For hop, then X-Real-IP", () => {
    expect(clientIp(h({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "10.0.0.1" }))).toBe("203.0.113.9");
    expect(clientIp(h({ "x-forwarded-for": "198.51.100.4, 172.18.0.2", "x-real-ip": "172.18.0.2" }))).toBe("198.51.100.4");
    expect(clientIp(h({ "x-real-ip": "198.51.100.7" }))).toBe("198.51.100.7");
    expect(clientIp(h({}))).toBeNull();
    expect(clientIp(null)).toBeNull();
  });
  it("unwraps IPv4-mapped addresses and ignores junk", () => {
    expect(clientIp(h({ "x-forwarded-for": "::ffff:198.51.100.4" }))).toBe("198.51.100.4");
    expect(clientIp(h({ "cf-connecting-ip": "<script>", "x-forwarded-for": "198.51.100.4" }))).toBe("198.51.100.4");
  });
});

describe("home page sections", () => {
  it("hero buttons are real routes", () => {
    const hero = defaultHomepageSections()[0].props;
    expect(hero.ctaHref).toBe("/configure");
    expect(hero.secondaryHref).toBe("/demo");
    expect(hero.ctaText).toBe("Configure Server");
    expect(hero.secondaryText).toBe("Try Live Demo");
  });
  it("saved layouts with dead anchors and the old pay answer are upgraded", () => {
    const out = parseSections([
      { id: "h", type: "HeroBanner", visible: true, props: { ctaHref: "#plans", ctaText: "Build your server", secondaryHref: "#configurator", secondaryText: "Custom server" } },
      { id: "f", type: "FaqAccordion", visible: true, props: { items: [{ q: "How do I pay?", a: "Open a Top-up ticket and pay by bank transfer." }, { q: "Other", a: "Keep me" }] } },
    ]);
    expect(out[0].props.ctaHref).toBe("/plans");
    expect(out[0].props.secondaryHref).toBe("/configure");
    const faq = out.find((s) => s.type === "FaqAccordion")!.props.items!;
    expect(faq[0].a).toBe(MISSING_CREDIT_FAQ);
    expect(faq[1].a).toBe("Keep me");
  });
});

describe("missing-credit proofs", () => {
  it("lists exactly five proofs and the FAQ tells the manual top-up story", () => {
    expect(PAYMENT_PROOFS).toHaveLength(5);
    expect(MISSING_CREDIT_FAQ).toContain("bank transfer");
    expect(MISSING_CREDIT_FAQ).toContain("Discord ticket");
    expect(MISSING_CREDIT_FAQ).toContain("website ticket");
    expect(MISSING_CREDIT_FAQ).toMatch(/open a support ticket/);
    for (const m of ["Apple Pay", "Google Pay", "NAPS", "online and automatic"]) expect(MISSING_CREDIT_FAQ).not.toContain(m);
    expect(MISSING_CREDIT_FAQ).not.toMatch(/top-?up ticket/i);
    expect(MISSING_CREDIT_FAQ).not.toContain("—");
  });
});
