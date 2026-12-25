import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Modal portals into document.body and mounts in an effect: render it inline (same mocks as tests/modal-storefront.test.ts).
vi.mock("react-dom", async (orig) => ({ ...(await orig<typeof import("react-dom")>()), createPortal: (node: unknown) => node }));
vi.mock("react", async (orig) => {
  const actual = await orig<typeof import("react")>();
  return { ...actual, useEffect: (fn: () => void) => { try { fn(); } catch { /* focus trap needs a DOM */ } }, useState: (init: unknown) => (init === false ? [true, () => {}] : actual.useState(init as never)) };
});

import { DICT, translate } from "@/lib/i18n-dict";
import { checkPortChoice } from "@/lib/port-choice";
import { portPoolConfig } from "@/lib/ports";
import { localizePortMessage } from "@/lib/port-message-i18n";
import { EXACT_MESSAGES, limitLabel, limitUnit, localizeCapReason, localizeCheckoutMessage, localizeJavaMessage } from "@/lib/checkout-message-i18n";
import { checkJava } from "@/lib/java";
import { builderBreakdown } from "@/lib/builder-limits";
import { DEFAULT_PLAN_CONFIG } from "@/lib/plan-config";
import { validateSubdomain } from "@/lib/subdomain-rules";
import { validateSlug } from "@/lib/server-slug";
import { fullSpotsMessage } from "@/lib/capacity-math";
import { Modal } from "@/components/ui/primitives";
import { PolicyNotice } from "@/components/policy-page";

vi.stubGlobal("document", { body: {} });

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const ARABIC = /[\u0600-\u06FF]/;

/** Wizard-route files whose visible text must come from the dictionary. */
const FILES = [
  "src/app/(store)/configure/page.tsx",
  "src/app/(store)/plans/page.tsx",
  "src/app/(store)/layout.tsx",
  "src/components/order/order-wizard.tsx",
  "src/components/order/ram-picker.tsx",
  "src/components/order/mode-switch.tsx",
  "src/components/version-picker.tsx",
  "src/components/storefront/waitlist-form.tsx",
  "src/components/policy-page.tsx",
  "src/components/wallet/topup-modal.tsx",
];

/** Keys built from a template literal (`tr(`cfg.band.${band}`)` etc.), listed explicitly. */
const DYNAMIC_KEYS = [
  ...["tiny", "small", "medium", "large", "huge"].map((b) => `cfg.band.${b}`),
  ...["ram", "vcpu", "disk", "players", "backups", "ports", "databases"].map((id) => `cfg.lim.l.${id}`),
  ...["cores", "port", "slots", "databases", "players"].flatMap((u) => [`cfg.u.${u}`, `cfg.u1.${u}`]),
];

/** Brand / product terms that are customarily kept in Latin: their Arabic string may equal the English one. */
const SAME_AS_EN_ALLOWED = new Set([
  "cfg.band.tiny", // "Vanilla" is the Minecraft edition name used as is in Arabic communities
  "cfg.band.medium", // "Fabric / Paper" are product names
]);

function scannedKeys(): string[] {
  const keys = new Set<string>(DYNAMIC_KEYS);
  for (const f of FILES) {
    const src = read(f);
    for (const m of src.matchAll(/\b(?:tr|t|translate)\(\s*(?:[a-zA-Z]+,\s*)?"([a-zA-Z0-9_.]+)"/g)) keys.add(m[1]);
  }
  // keys referenced by the message-mapping modules
  for (const f of ["src/lib/port-message-i18n.ts", "src/lib/checkout-message-i18n.ts"]) {
    for (const m of read(f).matchAll(/"((?:err|port|java|cfg|ver)\.[\w.]+)"/g)) keys.add(m[1]);
  }
  for (const [, , key] of EXACT_MESSAGES) keys.add(key);
  return [...keys].filter((k) => !k.startsWith("sw.") && !k.endsWith(".")); // sw.* keys are built per software and covered by tests/plan-software-keys.test.ts
}

const SAMPLE: Record<string, string | number> = { n: 12, gb: 8, min: 2, max: 16, price: "5 QAR", total: "30 QAR", unit: "GB", label: "vCPU", code: "SAVE10", addr: "1.2.3.4:25610", range: "25600-25699", proto: "TCP", hint: "TCP 25600+", reason: "x", id: 42, name: "Velocity", java: 17, need: 21, v: "1.20.4", used: 3, terms: "T", privacy: "P", refunds: "R", currency: "QAR", open: 1, brand: "B", date: "1 Jan", file: "f", folder: "/", i: 1, p: "/x", q: "q", email: "a@b.c", amount: 5, os: "OS", browser: "B", device: "D", when: "now", version: "1.20", cores: 2, address: "1.2.3.4", phrase: "RESTORE", what: "x" };
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("Arabic checkout: dictionary coverage", () => {
  const keys = scannedKeys();
  it("scans a meaningful set of keys", () => {
    expect(keys.length).toBeGreaterThan(80);
  });
  it("every key used by the order pages exists in DICT", () => {
    for (const k of keys) expect(DICT[k], `missing DICT key ${k}`).toBeTruthy();
  });
  it("every Arabic string is real: non-empty, Arabic script, distinct from English (tiny brand allowlist)", () => {
    for (const k of keys) {
      const e = DICT[k];
      expect(e.ar.trim(), k).not.toBe("");
      expect(ARABIC.test(e.ar) || SAME_AS_EN_ALLOWED.has(k), `${k} has no Arabic script`).toBe(true);
      if (!SAME_AS_EN_ALLOWED.has(k)) expect(e.ar, `${k} AR equals EN`).not.toBe(e.en);
    }
  });
  it("English and Arabic carry the same {placeholders}", () => {
    for (const k of keys) expect(placeholders(DICT[k].ar), k).toEqual(placeholders(DICT[k].en));
  });
  it("renders every key in both languages with no raw key and no {var} left", () => {
    for (const k of keys) {
      for (const lang of ["en", "ar"] as const) {
        const out = translate(lang, k, SAMPLE);
        expect(out, `${lang} ${k}`).not.toBe(k);
        expect(out, `${lang} ${k}`).not.toMatch(/\{\w+\}/);
        expect(out.trim(), `${lang} ${k}`).not.toBe("");
      }
    }
  });
  it("keeps the English wording the e2e and unit tests pin", () => {
    expect(translate("en", "cfg.lim.per", { price: "5 QAR", unit: "GB", total: "30 QAR" })).toBe("5 QAR per GB = 30 QAR");
    expect(translate("en", "cfg.portOpt", { hint: "TCP 25600+" })).toBe("(optional, TCP 25600+)");
    expect(translate("en", "cfg.cap.extraPlan", { n: 4, unit: "cores" })).toBe("Max reached: 4 cores plan limit");
    expect(translate("en", "topup.title")).toBe("Add funds to your wallet");
    expect(translate("en", "cfg.lim.foot", { price: "5 QAR" })).toContain("RAM is billed at 5 QAR per GB / month.");
  });
});

describe("Arabic checkout: port messages", () => {
  const pool = portPoolConfig({});
  const none = { tcp: [] as number[], udp: [] as number[] };
  const cases = [
    { name: "Java out of range (below)", c: checkPortChoice({ edition: "JAVA", port: 25565 }, pool, none), en: "Out of range, use 25600-25699 (TCP)", digits: ["25600", "25699", "TCP"] },
    { name: "Java out of range (above)", c: checkPortChoice({ edition: "JAVA", port: 25700 }, pool, none), en: "Out of range, use 25600-25699 (TCP)", digits: ["25600", "25699", "TCP"] },
    { name: "Bedrock out of range", c: checkPortChoice({ edition: "BEDROCK", port: 19100 }, pool, none), en: "Out of range, use 19160-19259 (UDP)", digits: ["19160", "19259", "UDP"] },
    { name: "not a whole number", c: checkPortChoice({ edition: "JAVA", port: 1.5 }, pool, none), en: "Enter a whole port number (25600-25699)", digits: ["25600", "25699"] },
    { name: "not a whole number (Bedrock)", c: checkPortChoice({ edition: "BEDROCK", port: Number.NaN }, pool, none), en: "Enter a whole port number (19160-19259)", digits: ["19160", "19259"] },
    { name: "in use (Java TCP)", c: checkPortChoice({ edition: "JAVA", port: 25610 }, pool, { tcp: [25610], udp: [] }), en: "In use, pick another port", digits: [] },
    { name: "in use (Bedrock pair)", c: checkPortChoice({ edition: "BEDROCK", port: 19170 }, pool, { tcp: [], udp: [19170] }), en: "In use, pick another port", digits: [] },
    { name: "available", c: checkPortChoice({ edition: "JAVA", port: 25611 }, pool, none), en: "Available", digits: [] },
  ];
  it("pins every English message checkPortChoice produces (a wording change must update the mapping)", () => {
    for (const x of cases) expect(x.c.message, x.name).toBe(x.en);
    expect(new Set(cases.map((x) => x.c.state))).toEqual(new Set(["out_of_range", "in_use", "available"]));
  });
  it("keeps English untouched and maps every message to Arabic with the numbers preserved", () => {
    for (const x of cases) {
      expect(localizePortMessage(x.c.message, "en"), x.name).toBe(x.c.message);
      const ar = localizePortMessage(x.c.message, "ar");
      expect(ar, x.name).not.toBe(x.c.message);
      expect(ar, x.name).toMatch(ARABIC);
      for (const d of x.digits) expect(ar, x.name).toContain(d);
      expect(ar, x.name).not.toMatch(/\{\w+\}/);
    }
  });
  it("maps the wizard fallback and the checkPort action message, and pins their source literals", () => {
    // The wizard's generic failure text lives in port-choice.ts (PORT_CHECK_FAILED) since the anonymous-port fix.
    expect(read("src/lib/port-choice.ts")).toContain('PORT_CHECK_FAILED = "Could not check the port, try again"');
    expect(read("src/actions/order.ts")).toContain('"Choose Java (TCP) or Bedrock (UDP) first"');
    for (const m of ["Could not check the port, try again", "Choose Java (TCP) or Bedrock (UDP) first"]) expect(localizePortMessage(m, "ar")).toMatch(ARABIC);
  });
  it("shows the wizard's port message through the mapping at both render sites", () => {
    const wizard = read("src/components/order/order-wizard.tsx");
    expect(wizard.match(/localizePortMessage\(portStatus\.message, lang\)/g)?.length).toBe(2);
  });
});

describe("Arabic checkout: server reasons and errors", () => {
  it("every mapped English literal still exists in its source file", () => {
    for (const [file, text] of EXACT_MESSAGES) expect(read(file), `${text} in ${file}`).toContain(text);
  });
  it("maps every exact message to Arabic and leaves English alone", () => {
    for (const [, text] of EXACT_MESSAGES) {
      expect(localizeCheckoutMessage(text, "en")).toBe(text);
      expect(localizeCheckoutMessage(text, "ar"), text).toMatch(ARABIC);
    }
  });
  it("maps the live validators' messages (subdomain, server name, capacity) with numbers kept", () => {
    const msgs = [validateSubdomain("a"), validateSubdomain("Bad_Name"), validateSubdomain("-abc"), validateSubdomain("ab--cd"), validateSubdomain("admin"), validateSlug("a"), validateSlug("_ab"), fullSpotsMessage({ used: 3, max: 5 }), "Only 2 GB RAM is available right now.", "Subdomain: That subdomain is reserved."];
    for (const m of msgs) {
      expect(m, "validator returned a message").toBeTruthy();
      const ar = localizeCheckoutMessage(m!, "ar");
      expect(ar, m!).not.toBe(m);
      expect(ar, m!).toMatch(ARABIC);
    }
    expect(localizeCheckoutMessage("Only 2 GB RAM is available right now.", "ar")).toContain("2");
    expect(localizeCheckoutMessage(fullSpotsMessage({ used: 3, max: 5 }), "ar")).toContain("3/5");
    expect(localizeCheckoutMessage("Something unknown", "ar")).toBe("Something unknown");
  });
  it("maps Java compatibility messages and builder cap badges", () => {
    for (const j of [checkJava(8, "1.20.4"), checkJava(17, "1.21.1", "PAPER"), checkJava(11, "1.20.4", "VELOCITY"), checkJava(21, "1.8.9")]) {
      if (j.level === "ok") continue;
      expect(localizeJavaMessage(j.message, "ar"), j.message).toMatch(ARABIC);
      expect(localizeJavaMessage(j.message, "en")).toBe(j.message);
    }
    for (const c of ["Max reached: Node capacity, 12 GB free right now", "Max reached: admin limit 32 GB", "Max reached: plan maximum 16 GB", "Max reached: 4 cores plan limit", "Max reached: 8 players admin limit"]) {
      const ar = localizeCapReason(c, "ar");
      expect(ar, c).toMatch(ARABIC);
      expect(ar, c).toMatch(/\d/);
      expect(localizeCapReason(c, "en")).toBe(c);
    }
  });
  it("maps cap reasons generated by the real builderBreakdown (node, admin, plan, extras) and pins their source wording", () => {
    const open = { ...DEFAULT_PLAN_CONFIG, extraVcpuPriceQar: 5, extraVcpuMax: 4, extraPlayersMax: 10, adminCapMultiplier: 2, adminMaxRamGb: DEFAULT_PLAN_CONFIG.maxRamGb + 8 };
    const reasons = [
      ...builderBreakdown(open, open.maxRamGb, open.maxRamGb + 50).rows,
      ...builderBreakdown(open, open.maxRamGb, 3).rows,
      ...builderBreakdown(open, open.adminMaxRamGb, open.adminMaxRamGb + 50, { isAdmin: true }).rows,
      ...builderBreakdown(open, 4, 64, { extras: { vcpu: 4, players: 10 } }).rows,
      ...builderBreakdown(open, 4, 64, { isAdmin: true, extras: { vcpu: 8 } }).rows,
    ].map((r) => r.capReason).filter((x): x is string => !!x);
    const kinds = new Set(reasons.map((r) => (r.match(/Node capacity|admin limit \d+ GB|plan maximum|plan limit|admin limit$/) ?? [""])[0]));
    expect(kinds.size).toBeGreaterThanOrEqual(5);
    for (const r of reasons) {
      const ar = localizeCapReason(r, "ar");
      expect(ar, r).toMatch(ARABIC);
      expect(ar, r).not.toMatch(/Max reached|cfg\./);
    }
    const src = read("src/lib/builder-limits.ts");
    for (const frag of ["Max reached: Node capacity, ", " GB free right now", "Max reached: admin limit ", "Max reached: plan maximum ", "Max reached: ${caps[k]} ${EXTRA_META[k].unit}", '"admin limit" : "plan limit"']) expect(src, frag).toContain(frag);
    const order = read("src/actions/order.ts");
    for (const frag of ["Only ${cap.remainingRamGb} GB RAM is available right now.", "Subdomain: ${avail.reason}"]) expect(order, frag).toContain(frag);
  });
  it("passes unknown units through instead of leaking a raw key", () => {
    expect(limitUnit("en", 2, "zzz")).toBe("zzz");
    expect(limitUnit("ar", 1, "zzz")).toBe("zzz");
    expect(localizeCapReason("Max reached: 3 zzz plan limit", "ar")).not.toContain("cfg.");
  });
  it("keeps English row labels and units identical to builder-limits", () => {
    expect(limitLabel("en", "disk", "x")).toBe("NVMe disk");
    expect(limitLabel("en", "ports", "x")).toBe("Dedicated port");
    expect(limitLabel("ar", "nope", "fallback")).toBe("fallback");
    expect(limitUnit("en", 1, "databases")).toBe("database");
    expect(limitUnit("en", 3, "cores")).toBe("cores");
    expect(limitUnit("ar", 4, "GB")).toBe("GB");
    expect(limitUnit("ar", 4, "cores")).toMatch(ARABIC);
  });
});

describe("Arabic checkout: no hard-coded English left in the order UI", () => {
  const PHRASES: Record<string, string[]> = {
    "src/app/(store)/configure/page.tsx": ["Deploy your server", "Pick your RAM, we size the rest.", "Custom sizes are switched off", ">View plans<", 'title: "Custom server"'],
    "src/app/(store)/plans/page.tsx": ["Deploy your server", "Pick a ready-made package", "There are no fixed plans", ">Build a custom server<", "Need something different?", 'title: "Plans"'],
    "src/app/(store)/layout.tsx": ['aria-label="Storefront"', 'aria-label="Product"', 'aria-label="Policies"'],
    "src/components/order/order-wizard.tsx": ["Checking the port…", "Choose an available port or leave", "Promo ${", '"Server ordered"', "Version: always the newest", "Preferred port", "e.g. 19170", "e.g. 25610", " is available", "Leave empty and we pick", "Checking…"],
    "src/components/order/ram-picker.tsx": ["Limits &amp; unit prices", "Free / Included", "RAM is billed at", "of up to", "Extra ${", "BAND_PACK", "Heavy modpacks", "fixed ${", ' to ${r.max}'],
    "src/components/order/mode-switch.tsx": ['aria-label="Order mode"'],
    "src/components/version-picker.tsx": ['"Could not refresh"', "(snapshot)", "(very old)", "Refresh version list", "Older versions", "Snapshots / experimental", "Live catalog", "Cached catalog", "Built-in catalog", "Mojang lists Java", "e.g. 1.20", ">Search<"],
    "src/components/storefront/waitlist-form.tsx": ["You're on the list!", 'aria-label="Name"', 'aria-label="Email for waitlist"'],
    "src/components/policy-page.tsx": ["By paying you agree"],
    "src/components/wallet/topup-modal.tsx": ["Add funds to your wallet"],
  };
  for (const [file, phrases] of Object.entries(PHRASES)) {
    it(`${file} keeps those phrases in the dictionary only`, () => {
      const src = read(file);
      for (const p of phrases) expect(src, p).not.toContain(p);
    });
  }
  it("passes the language down to every language-aware child", () => {
    const wizard = read("src/components/order/order-wizard.tsx");
    expect(wizard).toMatch(/<VersionPicker[^>]*lang=\{lang\}/);
    expect(wizard).toMatch(/<PolicyNotice[^>]*lang=\{lang\}/);
    expect(wizard).toMatch(/<TopUpModal\s+storefront\b[\s\S]*?lang=\{lang\}/);
    const topup = read("src/components/wallet/topup-modal.tsx");
    // dashboard wallet modals pass no lang: they must not get dir / lang attributes
    expect(topup).toContain('dir={lang === "ar" ? "rtl" : undefined} lang={lang === "ar" ? "ar" : undefined}');
    expect(topup).toContain("<PolicyNotice");
    expect(topup).toMatch(/PolicyNotice[^>]*lang=\{lang\}/);
  });
});

describe("Arabic checkout: PolicyNotice", () => {
  it("renders the English sentence exactly as before and an Arabic sentence with the same three links", () => {
    const en = renderToStaticMarkup(createElement(PolicyNotice));
    expect(en.replace(/<[^>]+>/g, "")).toBe("By paying you agree to our Terms, Privacy Policy and Refund Policy.");
    const ar = renderToStaticMarkup(createElement(PolicyNotice, { lang: "ar" }));
    expect(ar.replace(/<[^>]+>/g, "")).toMatch(ARABIC);
    for (const href of ["/terms", "/privacy", "/refunds"]) {
      expect(en).toContain(`href="${href}"`);
      expect(ar).toContain(`href="${href}"`);
    }
    expect(ar).not.toContain("By paying");
  });
});

describe("Arabic checkout: Modal props", () => {
  const html = (props: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(Modal, { open: true, onClose: () => {}, title: "T", children: "body", ...props }));
  it("keeps the defaults for every other caller: English Close, no dir / lang attributes", () => {
    const out = html();
    expect(out).toContain('aria-label="Close"');
    // the direction is always explicit now (ltr / en), so a portaled dialog never inherits another language from <html>
    expect(out).toMatch(/^<div[^>]* dir="ltr"/);
    expect(out).toMatch(/^<div[^>]* lang="en"/);
  });
  it("applies dir, lang and closeLabel only when given", () => {
    const out = html({ dir: "rtl", lang: "ar", closeLabel: "إغلاق" });
    expect(out).toMatch(/^<div[^>]* dir="rtl"/);
    expect(out).toMatch(/^<div[^>]* lang="ar"/);
    expect(out).toContain('aria-label="إغلاق"');
    expect(out).not.toContain('aria-label="Close"');
  });
});

describe("Arabic checkout: toast direction", () => {
  it("follows the nearest [data-lang] wrapper (storefront, app shell, panel) and falls back to <html>; the root layout reads the language only through getLocale()", () => {
    const toast = read("src/components/ui/toast.tsx");
    expect(toast).toContain("resolveUiLang(forced)");
    expect(read("src/lib/page-lang.ts")).toContain('doc.querySelector("[data-lang]") ?? doc.documentElement');
    expect(toast).toContain("dir={dir}");
    expect(read("src/app/layout.tsx")).not.toContain("cookies");
    // the dismiss label follows the same wrapper and defaults to English
    expect(toast).toContain('useState("Dismiss notification")');
    expect(toast).toContain("aria-label={dismissLabel}");
    expect(translate("en", "toast.dismiss")).toBe("Dismiss notification");
    expect(translate("ar", "toast.dismiss")).toMatch(ARABIC);
  });
});
