import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/actions/lifecycle", () => ({ joinWaitlist: vi.fn() }));

import { HostingStrip } from "@/components/order/hosting-strip";
import { StorefrontSections } from "@/components/storefront/sections";
import { DICT } from "@/lib/i18n-dict";
import type { StoreCapacity, StoreHosting } from "@/lib/store-types";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const cap: StoreCapacity = { maxSlots: 10, maxRamGb: 24, remainingSlots: 5, remainingRamGb: 14, outOfStock: false, spotsMax: 10, spotsUsed: 5, spotsRemaining: 5 };

const home = (lang: "en" | "ar", hosting?: StoreHosting | null, extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(StorefrontSections, {
      settings: { homepageSections: [{ id: "h", type: "HeroBanner", visible: true, props: { title: "T", subtitle: "S", ctaText: "B", ctaHref: "/configure", ...extra } }], homepageSectionsAr: {}, currency: "QAR", discordInviteUrl: null },
      network: [],
      capacity: cap,
      lang,
      hosting,
    } as never),
  );

describe("home trust row", () => {
  it("keeps the single trust-badges row with glass-violet and no second strip", () => {
    const html = home("en");
    expect(html.match(/data-testid="trust-badges"/g)).toHaveLength(1);
    expect(html.match(/<[^>]*data-testid="trust-badges"[^>]*>/)?.[0]).toMatch(/\bglass-violet\b/);
    expect(html).not.toContain("hosting-strip");
  });
  it("falls back to the static copy with no hosting data, and shows no uptime or note", () => {
    const html = home("en", null);
    expect(html).toContain("Hosted in Doha");
    expect(html).not.toContain("trust-uptime");
    expect(html).not.toContain("trust-note");
  });
  it("shows the node region and measured uptime with the days covered", () => {
    const html = home("en", { region: "Doha, Qatar", uptime: { pct: 99.9, days: 14 } });
    expect(html).toContain("Hosted in <bdi dir=\"auto\">Doha, Qatar</bdi>");
    expect(html).toMatch(/<bdi dir="ltr" class="num">99\.9<\/bdi>% uptime, last <bdi dir="ltr" class="num">14<\/bdi> days/);
  });
  it("renders the Arabic variant with isolated LTR values", () => {
    const html = home("ar", { region: "Doha, Qatar", uptime: { pct: 99.9, days: 14 } });
    expect(html).toContain("مستضاف في <bdi dir=\"auto\">Doha, Qatar</bdi>");
    expect(html).toMatch(/نسبة التشغيل <bdi dir="ltr" class="num">99\.9<\/bdi>%، آخر <bdi dir="ltr" class="num">14<\/bdi> يوماً/);
    expect(home("ar", { region: "Doha, Qatar", uptime: { pct: 98.5, days: 7 } })).toContain("أيام");
  });
  it("region unset keeps the static edge copy and still shows measured uptime", () => {
    const html = home("en", { region: null, uptime: { pct: 99.9, days: 14 } });
    expect(html).toContain("Hosted in Doha");
    expect(html).toContain("trust-uptime");
  });
  it("region and uptime both null render nothing extra", () => {
    const html = home("en", { region: null, uptime: null });
    expect(html).toContain("Hosted in Doha");
    expect(html).not.toContain("trust-uptime");
  });
  it("omits the uptime sub-line when there is not enough data", () => {
    expect(home("en", { region: "Doha, Qatar", uptime: null })).not.toContain("trust-uptime");
  });
  it("renders the admin trust note only when non-empty", () => {
    expect(home("en", null, { trustNote: "  " })).not.toContain("trust-note");
    expect(home("en", null, { trustNote: "Partner network" })).toMatch(/data-testid="trust-note"[^>]*><bdi>Partner network<\/bdi>/);
  });
});

describe("trust note guards", () => {
  it("ignores a non-string note and caps a long one", () => {
    expect(() => home("en", null, { trustNote: 42 })).not.toThrow();
    expect(home("en", null, { trustNote: 42 })).not.toContain("trust-note");
    const html = home("en", null, { trustNote: "x".repeat(400) });
    expect(html).toContain("x".repeat(280));
    expect(html).not.toContain("x".repeat(281));
  });
  it("renders an Arabic region with dir=auto and keeps figures LTR", () => {
    const html = home("ar", { region: "الدوحة، قطر", uptime: { pct: 99.9, days: 14 } });
    expect(html).toContain('<bdi dir="auto">الدوحة، قطر</bdi>');
    expect(html).toContain('<bdi dir="ltr" class="num">99.9</bdi>');
  });
});

describe("configure hosting strip", () => {
  it("renders region, NVMe, backups and the ping chip (en)", () => {
    const html = renderToStaticMarkup(createElement(HostingStrip, { region: "Doha, Qatar", backups: true, lang: "en" }));
    expect(html).toContain('data-testid="hosting-strip"');
    expect(html).toContain("Hosted in <bdi dir=\"auto\">Doha, Qatar</bdi>");
    expect(html).toContain("NVMe storage");
    expect(html).toContain("Backups included");
    expect(html.match(/data-testid="ping-chip"/g)).toHaveLength(1);
    expect(html).toMatch(/flex-wrap/);
  });
  it("renders Arabic copy with isolated region and no English phrases", () => {
    const html = renderToStaticMarkup(createElement(HostingStrip, { region: "Doha, Qatar", backups: true, lang: "ar" }));
    expect(html).toContain("مستضاف في");
    expect(html).toContain("تخزين NVMe");
    expect(html).toContain("نسخ احتياطية مشمولة");
    expect(html).not.toContain("Hosted in");
    expect(html).not.toContain("Backups included");
  });
  it("a null region omits the Hosted in item", () => {
    expect(renderToStaticMarkup(createElement(HostingStrip, { region: null, backups: true, lang: "en" }))).not.toContain("Hosted in");
  });
  it("drops the region and backups items when they are not backed", () => {
    const html = renderToStaticMarkup(createElement(HostingStrip, { backups: false, lang: "en" }));
    expect(html).not.toContain("Hosted in");
    expect(html).not.toContain("Backups included");
    expect(html).toContain("NVMe storage");
  });
  it("is mounted in both the waitlist and the in-stock wizard, each right after the capacity badge", () => {
    const w = src("src/components/order/order-wizard.tsx");
    expect(w.match(/<HostingStrip/g)).toHaveLength(2);
    const badges = [...w.matchAll(/<CapacityBadge/g)].map((m) => m.index!);
    const strips = [...w.matchAll(/<HostingStrip/g)].map((m) => m.index!);
    expect(badges).toHaveLength(2);
    badges.forEach((b, i) => {
      expect(b).toBeLessThan(strips[i]);
      expect(w.slice(b, strips[i])).not.toContain("<Step");
    });
  });
});

describe("unverified claims guard", () => {
  const BANNED = /ddos|attack|shield|instant|\b60\b|second|ksa|saudi|uae|emirates|kuwait|gcc|gulf|latency|\bms\b|ثوان|فوري|هجوم|السعودية|الإمارات|الكويت|الخليج/i;
  const NEW_KEYS = ["trust.hostedIn", "trust.uptime", "trust.uptime.few"];
  it("new trust copy makes no ddos, provisioning-time, Gulf-country or latency claim", () => {
    for (const k of NEW_KEYS) {
      expect(DICT[k], k).toBeDefined();
      expect(DICT[k].en, k).not.toMatch(BANNED);
      expect(DICT[k].ar, k).not.toMatch(BANNED);
      expect(/[\u0600-\u06FF]/.test(DICT[k].ar), k).toBe(true);
      const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
      expect(ph(DICT[k].ar), k).toBe(ph(DICT[k].en));
    }
  });
  it("no other trust.* key is added beyond the allow-listed pre-existing ones", () => {
    const allowed = new Set(["trust.nvme", "trust.nvme.h", "trust.edge", "trust.edge.h", "trust.instant", "trust.instant.h", "trust.panel", "trust.panel.h", ...NEW_KEYS]);
    for (const k of Object.keys(DICT)) if (k.startsWith("trust.")) expect(allowed.has(k), k).toBe(true);
  });
});
