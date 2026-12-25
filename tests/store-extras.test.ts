import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DEFAULT_PLAN_CONFIG, clampRam, type PlanConfig } from "@/lib/plan-config";
import { maxPlayersForRam } from "@/lib/packages";
import { tierShortcuts, tierShortcutsExcluding } from "@/lib/tier-shortcuts";
import { capacityGuidance } from "@/lib/capacity-guidance";
import { networkPill } from "@/lib/network-pill";
import { cardAddress, quickActions } from "@/lib/dash-card";
import { recommendedJava } from "@/lib/java";
import { orderRedirectTarget, STORE_NAV } from "@/lib/store-routes";
import { DEFAULT_SECTION_ORDER, HOME_HIDDEN_TYPES, defaultHomepageSections } from "@/lib/sections";
import { PLATFORM_FEATURES } from "@/lib/platform-features";
import { translate } from "@/lib/i18n-dict";

const src = (f: string) => readFileSync(f, "utf8");
const cfg = (o: Partial<PlanConfig> = {}): PlanConfig => ({ ...DEFAULT_PLAN_CONFIG, ...o });

describe("tierShortcuts", () => {
  it("gives Beginner / Survival / PvP Pro / Network from the default 2-16 GB config", () => {
    const t = tierShortcuts(cfg(), 100);
    expect(t.map((x) => x.label)).toEqual(["Beginner", "Survival", "PvP Pro", "Network"]);
    expect(t.map((x) => x.ramGb)).toEqual([2, 4, 8, 16]);
    for (const x of t) {
      expect(x.players).toBe(maxPlayersForRam(x.ramGb, DEFAULT_PLAN_CONFIG));
      expect(x.labelAr).toBeTruthy();
      expect(x.blurb).toBeTruthy();
      expect(x.key).toBeTruthy();
    }
  });
  it("derives RAM from the admin's min / max / step, always on the grid", () => {
    const c = cfg({ minRamGb: 3, maxRamGb: 20, ramStepGb: 2 });
    for (const x of tierShortcuts(c, 100)) {
      expect(clampRam(x.ramGb, c)).toBe(x.ramGb);
      expect((x.ramGb - c.minRamGb) % c.ramStepGb).toBe(0);
    }
    expect(tierShortcuts(c, 100)[0].ramGb).toBe(3);
  });
  it("drops duplicates after clamping (low max, high min)", () => {
    expect(tierShortcuts(cfg({ maxRamGb: 6 }), 100).map((x) => x.ramGb)).toEqual([2, 4, 6]);
    expect(tierShortcuts(cfg({ minRamGb: 4 }), 100).map((x) => [x.label, x.ramGb])).toEqual([["Beginner", 4], ["PvP Pro", 8], ["Network", 16]]);
    expect(new Set(tierShortcuts(cfg({ minRamGb: 1, maxRamGb: 2 }), 100).map((x) => x.ramGb)).size).toBe(tierShortcuts(cfg({ minRamGb: 1, maxRamGb: 2 }), 100).length);
  });
  it("drops tiers above the free pool and returns nothing when even the minimum is unavailable", () => {
    expect(tierShortcuts(cfg(), 6).map((x) => x.ramGb)).toEqual([2, 4]);
    expect(tierShortcuts(cfg(), 2).map((x) => x.ramGb)).toEqual([2]);
    expect(tierShortcuts(cfg(), 1)).toEqual([]);
    expect(tierShortcuts(cfg(), Number.NaN)).toEqual([]);
  });
  it("skips sizes an admin chip already offers so the picker never shows one size twice", () => {
    expect(tierShortcutsExcluding(cfg(), 100, cfg().workloadChips).map((x) => x.ramGb)).toEqual([2, 16]); // chips: 4, 8, 12
    expect(tierShortcutsExcluding(cfg(), 100, []).map((x) => x.ramGb)).toEqual([2, 4, 8, 16]);
  });
});

describe("capacityGuidance", () => {
  it("has one band per RAM range with sensible player ranges", () => {
    const bands = [1, 2, 3, 4, 5, 8, 9, 12, 13, 16, 17, 32].map((gb) => capacityGuidance(gb, DEFAULT_PLAN_CONFIG).band);
    expect(bands).toEqual(["tiny", "tiny", "small", "small", "medium", "medium", "large", "large", "huge", "huge", "huge", "huge"]);
    expect(capacityGuidance(6, DEFAULT_PLAN_CONFIG).text).toBe("Great for 10-25 players or medium Fabric/Paper servers");
    expect(capacityGuidance(6, DEFAULT_PLAN_CONFIG).players).toEqual([10, 25]);
  });
  it("never recommends more players than the RAM's slots allow", () => {
    const stingy = { maxPlayersPerGb: 3 }; // 6 GB grants 18 slots, below the 25 the band would suggest
    const g = capacityGuidance(6, stingy);
    expect(g.players).toEqual([10, 18]);
    expect(g.text).toContain("10-18");
    const tiny = capacityGuidance(6, { maxPlayersPerGb: 1 }); // 6 slots: a single number, never "6-6"
    expect(tiny.players[1]).toBe(maxPlayersForRam(6, { maxPlayersPerGb: 1 }));
    expect(tiny.players[0]).toBeLessThanOrEqual(tiny.players[1]);
    expect(tiny.text).toContain(`up to ${tiny.players[1]} players`);
  });
  it("is monotonic in RAM and has English and Arabic text without long dashes", () => {
    let prev = 0;
    for (let gb = 1; gb <= 40; gb++) {
      const g = capacityGuidance(gb, DEFAULT_PLAN_CONFIG);
      expect(g.players[1]).toBeGreaterThanOrEqual(prev);
      prev = g.players[1];
      expect(g.text.length).toBeGreaterThan(10);
      expect(g.textAr.length).toBeGreaterThan(10);
      expect(g.text + g.textAr).not.toMatch(/[—–]/);
    }
  });
  it("Java is picked automatically from the version (shown once next to the version select)", () => {
    expect(recommendedJava("1.21.4", "PAPER")).toBe(21);
    expect(recommendedJava("1.8.9", "PAPER")).toBe(8);
    expect(translate("en", "cfg.javaAuto", { n: 21 })).toBe("Java 21 picked automatically");
  });
});

describe("networkPill (hero)", () => {
  const m = (o: Partial<{ online: boolean; isFeatured: boolean; connectAddress: string }>) => ({ online: true, isFeatured: false, connectAddress: "play.example.net", ...o });
  it("returns null without data (never invents numbers)", () => {
    expect(networkPill([])).toBeNull();
  });
  it("counts online servers and prefers the featured online address", () => {
    const p = networkPill([m({ connectAddress: "a.example.net" }), m({ isFeatured: true, connectAddress: "main.example.net" }), m({ online: false, isFeatured: true, connectAddress: "off.example.net" })])!;
    expect(p).toEqual({ state: "up", onlineServers: 2, totalServers: 3, address: "main.example.net" });
  });
  it("reports down (no online dot) when every mode is offline", () => {
    const p = networkPill([m({ online: false }), m({ online: false })])!;
    expect(p.state).toBe("down");
    expect(p.onlineServers).toBe(0);
    expect(p.address).toBe("play.example.net");
  });
  it("has no address when none is configured", () => {
    expect(networkPill([m({ connectAddress: "  " })])!.address).toBeNull();
  });
});

describe("dashboard server card helpers", () => {
  const base = { subdomain: null, numericIp: "203.0.113.5", port: 25601 };
  it("builds the join address and masks nothing it should not copy", () => {
    expect(cardAddress(base, "drift.example")).toEqual({ text: "203.0.113.5:25601", copyable: true });
    expect(cardAddress({ ...base, subdomain: "Alpha" }, "drift.example")).toEqual({ text: "alpha.drift.example", copyable: true });
    expect(cardAddress({ ...base, numericIp: "203.0.***.5" }, "x")).toEqual({ text: "203.0.***.5:25601", copyable: false });
    expect(cardAddress({ subdomain: null, numericIp: null, port: null }, "x")).toEqual({ text: "-", copyable: false });
    expect(cardAddress({ ...base, port: 25565 }, "x").text).toBe("203.0.113.5");
  });
  it("enables only the quick actions that make sense for the status", () => {
    expect(quickActions("RUNNING", "ACTIVE")).toEqual({ start: false, restart: true, console: true });
    expect(quickActions("STOPPED", "ACTIVE")).toEqual({ start: true, restart: false, console: true });
    expect(quickActions("CRASHED", "ACTIVE")).toEqual({ start: true, restart: false, console: true });
    expect(quickActions("STARTING", "ACTIVE")).toEqual({ start: false, restart: false, console: true });
    expect(quickActions("INSTALLING", "ACTIVE")).toEqual({ start: false, restart: false, console: false });
    expect(quickActions("SUSPENDED", "ACTIVE")).toEqual({ start: false, restart: false, console: true });
    expect(quickActions("STOPPED", "DELETED")).toEqual({ start: false, restart: false, console: false });
    expect(quickActions("TERMINATED", "ACTIVE")).toEqual({ start: false, restart: false, console: false });
  });
  it("the card reuses the panel's serverPower action and shows no usage bars without data", () => {
    const card = src("src/components/dashboard/server-card.tsx");
    expect(card).toContain('serverPower(server.id, "start")');
    expect(card).toContain('serverPower(server.id, "restart")');
    expect(card).toContain("min-h-11");
    expect(card).not.toMatch(/fetch\(/);
  });
});

describe("configurator wiring", () => {
  const wizard = src("src/components/order/order-wizard.tsx");
  it("renders tier shortcuts inside the single Start-from picker", () => {
    expect(wizard).toContain('data-testid="tier-shortcut"');
    expect((wizard.match(/tr\("cfg\.preset"\)/g) ?? []).length).toBe(1);
    expect(wizard).toContain("tierShortcutsExcluding(cfg, available, sizeChips)");
    expect(wizard).toContain("setPkgId(null); setRam(t.ramGb)");
  });
  it("shows the capacity guidance once (summary card hides its own) and the Java line once", () => {
    expect(wizard).toContain("hideGuidance");
    expect(src("src/components/order/ram-picker.tsx")).toContain("{!hideGuidance && <CapacityGuidanceLine");
    expect((wizard.match(/data-testid="java-auto"/g) ?? []).length).toBe(1);
    // slider guidance only when no package is chosen, package guidance only when one is
    expect(wizard).toContain("{!pkg && <CapacityGuidanceLine");
    expect(wizard).toContain("{pkg && <CapacityGuidanceLine");
  });
  it("keeps exactly one deploy-button in the DOM; the mobile bar has its own test id and is hidden on lg+", () => {
    expect(wizard).not.toContain('data-testid="deploy-button"');
    expect((wizard.match(/deployAction\("deploy-button-mobile", true\)/g) ?? []).length).toBe(1);
    // the two in-page call sites are the sign-in branch and the signed-in branch of one ternary
    expect((wizard.match(/deployAction\("deploy-button", false\)/g) ?? []).length).toBe(2);
    expect(wizard).toContain('data-testid="mobile-deploy-bar"');
    const bar = wizard.slice(wizard.indexOf('data-testid="mobile-deploy-bar"') - 300, wizard.indexOf('data-testid="mobile-deploy-bar"'));
    expect(bar).toMatch(/fixed inset-x-0 bottom-0 z-30/);
    expect(bar).toContain("lg:hidden");
    expect(bar).toContain("env(safe-area-inset-bottom)");
    expect(wizard).toContain("pb-24");
    expect(wizard).toContain("lg:pb-0");
  });
  it("keeps the earlier fixes: merged picker, packageMode, desktop sticky summary", () => {
    expect(wizard).not.toContain("<WorkloadChips");
    expect(wizard).toContain("packagesEnabled(cfg.packageMode)");
    expect(wizard).toContain("lg:sticky");
  });
});

describe("hero network pill and home sections", () => {
  it("the hero renders the status pill and the showcase header drops its duplicate IP", () => {
    const sections = src("src/components/storefront/sections.tsx");
    expect(sections).toContain("<NetworkStatusPill");
    expect(sections).toContain("hideMainCopy={heroHasIp}");
  });
  it("default sections are unique and none repeats the plans / builder pages", () => {
    const types = defaultHomepageSections().map((s) => s.type);
    expect(new Set(types).size).toBe(types.length);
    expect(types).toEqual(DEFAULT_SECTION_ORDER);
    for (const hidden of HOME_HIDDEN_TYPES) expect(types).not.toContain(hidden);
  });
  it("FAQ questions are unique and none is just a feature card repeated", () => {
    const faq = defaultHomepageSections().find((s) => s.type === "FaqAccordion")!.props.items!;
    const qs = faq.map((i) => i.q.toLowerCase());
    expect(new Set(qs).size).toBe(qs.length);
    const titles = PLATFORM_FEATURES.map((f) => f.title.toLowerCase());
    for (const q of qs) expect(titles).not.toContain(q);
    expect(new Set(PLATFORM_FEATURES.map((f) => f.title)).size).toBe(PLATFORM_FEATURES.length);
  });
});

describe("route deduplication", () => {
  it("/order and /deploy forward to /configure (plans for fixed plans) and keep the query", () => {
    expect(orderRedirectTarget({})).toBe("/configure");
    expect(orderRedirectTarget({ ram: "6", preset: "abc" })).toBe("/configure?ram=6&preset=abc");
    expect(orderRedirectTarget({ plan: "starter" })).toBe("/plans?plan=starter");
    expect(src("src/app/(store)/order/page.tsx")).toContain("orderRedirectTarget");
    expect(src("src/app/(store)/deploy/page.tsx")).toContain("orderRedirectTarget");
  });
  it("/dashboard/deploy is a next.config redirect to /configure", () => {
    expect(src("next.config.ts")).toMatch(/source: "\/dashboard\/deploy", destination: "\/configure"/);
  });
  it("STORE_NAV has no duplicates and never lists the redirect-only routes", () => {
    const hrefs = STORE_NAV.map((n) => n.href as string);
    const keys = STORE_NAV.map((n) => n.key as string);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(new Set(keys).size).toBe(keys.length);
    for (const dead of ["/order", "/deploy", "/dashboard/deploy", "/configure"]) expect(hrefs).not.toContain(dead);
  });
  it("the dashboard nav has a single Deploy entry pointing at /configure", () => {
    const layout = src("src/app/dashboard/(main)/layout.tsx");
    expect((layout.match(/label: t\(lang, "nav\.deploy"\)/g) ?? []).length).toBe(1);
    expect(translate("en", "nav.deploy")).toBe("Deploy server");
    expect((layout.match(/href: "\/configure"/g) ?? []).length).toBe(1);
    expect(layout).not.toContain('"/dashboard/deploy"');
    expect(layout).not.toContain('"/order"');
  });
});
