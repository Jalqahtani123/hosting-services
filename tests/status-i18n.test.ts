// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DICT, translate } from "@/lib/i18n-dict";
import { localizeCatalogNote, STATIC_NOTE_EN } from "@/lib/catalog-note-i18n";
import { cachedNote } from "@/lib/version-catalog-core";

const read = (p: string) => readFileSync(p, "utf8");
const ARABIC = /[\u0600-\u06FF]/;
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const NEW_KEYS = Object.keys(DICT).filter((k) => /^(status\.(community|noPublic|state|players|bedrock|copy|copied|uptimeAria)|ping\.(idle|rate)|ver\.(note|age))/.test(k));

describe("status page i18n", () => {
  it("has the new keys with EN/AR parity, matching placeholders and Arabic script", () => {
    expect(NEW_KEYS.length).toBeGreaterThanOrEqual(30);
    for (const k of NEW_KEYS) {
      expect(DICT[k].en, k).not.toBe("");
      expect(placeholders(DICT[k].ar), k).toEqual(placeholders(DICT[k].en));
      expect(ARABIC.test(DICT[k].ar), k).toBe(true);
    }
  });
  it("status components take their text from the dictionary, not English literals", () => {
    const files = ["src/components/status/public-servers.tsx", "src/components/status/ping-tester.tsx"].map(read);
    for (const f of files) {
      expect(f).toContain("translate");
      for (const phrase of ["Community servers", "No public servers yet", "Servers that opt in", "Press the button to test", "Excellent, perfect", "Bedrock players:", "Players online", "Address copied", ">Copied<", "Copy address"]) {
        expect(f, phrase).not.toContain(phrase);
      }
    }
    expect(read("src/components/status/public-servers.tsx")).not.toMatch(/"Online"|"Offline"|"Starting"/);
    const page = read("src/app/(store)/status/page.tsx");
    expect(page).not.toContain("uptime, last 30 days");
    expect(page).not.toContain('title: "Status"');
    expect(page).toContain("lang={lang}");
  });
  it("has the state labels and isolates the player count", () => {
    for (const k of ["status.state.online", "status.state.offline", "status.state.starting"]) expect(DICT[k], k).toBeDefined();
    expect(read("src/components/status/public-servers.tsx")).toContain('<bdi dir="ltr">{count}</bdi>');
  });
  it("renders English output unchanged", () => {
    expect(translate("en", "status.players", { count: "3/10" })).toBe("3/10 players");
    expect(translate("en", "status.uptimeAria", { name: "Doha" })).toBe("Doha uptime, last 30 days");
    expect(translate("en", "ping.rate.good")).toBe("Good, fine for survival & SMP");
  });
});

describe("catalog note localisation", () => {
  it("keeps the English literal in sync with version-catalog-core.ts", () => {
    expect(read("src/lib/version-catalog-core.ts")).toContain(`STATIC_NOTE = ${JSON.stringify(STATIC_NOTE_EN)}`);
  });
  it("translates the static and cached notes to Arabic, leaves EN and unknown text alone", () => {
    expect(ARABIC.test(localizeCatalogNote(STATIC_NOTE_EN, "ar"))).toBe(true);
    expect(localizeCatalogNote(STATIC_NOTE_EN, "en")).toBe(STATIC_NOTE_EN);
    const now = new Date("2026-01-01T12:00:00Z");
    for (const ago of [0, 5 * 60_000, 3 * 3_600_000, 5 * 86_400_000]) {
      const en = cachedNote(new Date(now.getTime() - ago), now);
      const ar = localizeCatalogNote(en, "ar");
      expect(ARABIC.test(ar), en).toBe(true);
      expect(ar).not.toMatch(/\b(min|ago|cached)\b|\{/);
      expect(localizeCatalogNote(en, "en")).toBe(en);
    }
    const AGE = (_k: string, ms: number) => localizeCatalogNote(cachedNote(new Date(now.getTime() - ms), now), "ar").match(/المخزّنة (.+?): /)![1];
    expect(AGE("min", 0)).toBe("منذ لحظات");
    const M = 60_000, H = 3_600_000;
    expect([1, 2, 5, 12].map((n) => AGE("min", n * M))).toEqual(["قبل دقيقة", "قبل دقيقتين", "قبل 5 دقائق", "قبل 12 دقيقة"]);
    expect([1, 2, 5, 12].map((n) => AGE("h", n * H))).toEqual(["قبل ساعة", "قبل ساعتين", "قبل 5 ساعات", "قبل 12 ساعة"]);
    expect([2, 5, 12].map((n) => AGE("d", n * 24 * H))).toEqual(["قبل يومين", "قبل 5 أيام", "قبل 12 يوماً"]);
    expect(localizeCatalogNote("Something else", "ar")).toBe("Something else");
  });
  it("VersionPicker renders the note through the helper", () => {
    expect(read("src/components/version-picker.tsx")).toContain("localizeCatalogNote(remote.note, lang)");
  });
});

describe("bidi isolation of admin / data-driven text", () => {
  const FILES: Record<string, string[]> = {
    "src/components/storefront/sections.tsx": ["{item.q}", "{item.a}", "{s.props.title}", "{s.props.subtitle}", "{title}", "{subtitle}", "{p.title}", "{p.subtitle}", "{p.name}", "{p.description}", "{s.props.text}"],
    "src/components/storefront/plans-strip.tsx": ["{it.name}", "{it.blurb}", "{title}", "{subtitle}"],
    "src/components/order/order-wizard.tsx": ["{p.description}", "{p.name}", "{lang === \"ar\" && p.nameAr ? p.nameAr : p.name}", "{lang === \"ar\" ? t.blurbAr : t.blurb}"],
  };
  for (const [file, exprs] of Object.entries(FILES)) {
    it(`${file} wraps data text in <bdi>`, () => {
      const src = read(file);
      for (const e of exprs) {
        expect(src, e).toMatch(new RegExp(`<bdi[^>]*>${e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</bdi>`));
      }
    });
  }
});
