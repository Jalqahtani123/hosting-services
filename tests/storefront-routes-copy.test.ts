import { describe, expect, it } from "vitest";
import { clientIp } from "@/lib/client-ip";
import { defaultHomepageSections, defaultSectionProps, parseSections } from "@/lib/sections";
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
    expect(MISSING_CREDIT_FAQ).toContain("website ticket");
    expect(MISSING_CREDIT_FAQ).toContain("Discord ticket");
    expect(MISSING_CREDIT_FAQ).toMatch(/open a support ticket/);
    for (const m of ["NAPS", "online and automatic"]) expect(MISSING_CREDIT_FAQ).not.toContain(m);
    expect(MISSING_CREDIT_FAQ).not.toMatch(/top-?up ticket/i);
    expect(MISSING_CREDIT_FAQ).not.toContain("—");
  });
});

describe("previous default copy that named the old payment method is upgraded", () => {
  const OLD_FAQ = 'Wallet top-ups are confirmed by our team. Choose Add funds, then pay by bank transfer (with a website ticket) or through a Discord ticket, and your wallet is credited once we confirm your payment. If you paid but your DriftPVP balance did not change, open a support ticket and send all five of these so we can check and credit you: 1) Payment or transaction reference ID; 2) Exact amount paid (in QAR) and the date and time of payment; 3) Payment method used (bank transfer or Discord ticket); 4) Screenshot of the bank deduction or the payment confirmation receipt (attach the image, or paste a link); 5) Your DriftPVP account email address.';
  const OLD_HERO = 'NVMe storage, setup in seconds, one-click modpacks and a full control panel. Add funds by bank transfer or Discord ticket and you are ready.';
  it("exact old default FAQ answer and hero subtitle become the new defaults; edited text is untouched", () => {
    const out = parseSections([
      { id: "h", type: "HeroBanner", visible: true, props: { subtitle: OLD_HERO } },
      { id: "f", type: "FaqAccordion", visible: true, props: { items: [{ q: "How do I pay?", a: OLD_FAQ }, { q: "Other", a: "Keep me" }] } },
    ]);
    expect(out[0].props.subtitle).toBe(defaultSectionProps("HeroBanner").subtitle);
    expect(out[0].props.subtitle).not.toBe(OLD_HERO);
    const faq = out.find((s) => s.type === "FaqAccordion")!.props.items!;
    expect(faq[0].a).toBe(MISSING_CREDIT_FAQ);
    expect(faq[1].a).toBe("Keep me");
    const custom = parseSections([{ id: "h", type: "HeroBanner", visible: true, props: { subtitle: "My own subtitle" } }]);
    expect(custom[0].props.subtitle).toBe("My own subtitle");
  });
  it("is idempotent", () => {
    const once = parseSections([{ id: "f", type: "FaqAccordion", visible: true, props: { items: [{ q: "How do I pay?", a: OLD_FAQ }] } }]);
    expect(parseSections(once)).toEqual(once);
  });
});
