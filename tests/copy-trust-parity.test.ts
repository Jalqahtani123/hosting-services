import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MISSING_CREDIT_FAQ, PAYMENT_PROOFS } from "@/lib/payment-proof";
import { defaultSectionProps, parseSections } from "@/lib/sections";
import { DEFAULT_SECTION_AR, DICT, localizeSections, translate } from "@/lib/i18n-dict";
import { DEFAULT_PLAN_CONFIG, monthlyPriceMinor, workloadFor } from "@/lib/plan-config";
import { capacityGuidance } from "@/lib/capacity-guidance";
import { maxPlayersForRam } from "@/lib/packages";
import { MIN_ONLINE_PAYMENT } from "@/lib/gateways";
import { auditDetailsPreview } from "@/lib/audit-details";
import { sampledDays, summarizeUptime } from "@/lib/uptime-summary";
import { ALL_PERMISSIONS, NO_PERMISSIONS, maskIp } from "@/lib/rbac-types";

const read = (p: string) => readFileSync(p, "utf8");
const ONLINE_CLAIM = /NAPS|online and automatic|top up your wallet online|wallet online/i;

describe("payment story: manual top-ups (website ticket / Discord ticket), no online checkout", () => {
  it("the add-funds modal has no online gateway, so no public or admin copy may promise one", () => {
    expect(read("src/components/wallet/topup-modal.tsx")).not.toMatch(/from "@\/(actions|lib)\/[\w-]*(stripe|skipcash|checkout)/i);
    const hero = defaultSectionProps("HeroBanner").subtitle as string;
    expect(hero).not.toMatch(ONLINE_CLAIM);
    expect(hero).toContain("website ticket or Discord ticket");
    expect(String(DEFAULT_SECTION_AR.HeroBanner.subtitle)).not.toMatch(/أونلاين/);
    const arFaq = JSON.stringify(DEFAULT_SECTION_AR.FaqAccordion);
    expect(arFaq).not.toMatch(/أونلاين|NAPS/);
    expect(arFaq).toContain("تذكرة ديسكورد");
    expect(MISSING_CREDIT_FAQ).not.toMatch(ONLINE_CLAIM);
    expect(PAYMENT_PROOFS.join(" ")).not.toMatch(ONLINE_CLAIM);
  });
  it("admin copy matches: operations webhook label, appearance hint, one top-ups label", () => {
    expect(read("src/components/admin/operations.tsx")).not.toContain("credited automatically via Stripe");
    const hint = read("src/components/admin/appearance-builder.tsx");
    expect(hint).not.toContain("Customers add funds online");
    expect(hint).toContain("through a website ticket or a Discord ticket");
    expect(read("src/app/admin/layout.tsx")).toContain('label: "Top-ups & card audit"');
    const page = read("src/app/admin/topups/page.tsx");
    expect(page).toContain('title: "Top-ups & card audit"');
    expect(page).toContain('<PageHeader title="Top-ups & card audit">');
    expect(page).not.toContain("Wallet Top-Ups & Card Audit");
  });
  it("uses consistent ticket names in the modal dictionary (EN and AR)", () => {
    expect(DICT["topup.openWebsite"].en).toBe("Open Website Ticket");
    expect(DICT["topup.openDiscord"].en).toBe("Open Discord Ticket");
    expect(DICT["topup.openSupport"].en).toBe("Open a support ticket");
    for (const k of ["topup.openWebsite", "topup.openDiscord", "topup.openSupport"]) expect(DICT[k].ar).toMatch(/تذكرة/);
  });
});

describe("/status honesty and privacy", () => {
  const page = read("src/app/(store)/status/page.tsx");
  it("never renders the internal node name", () => {
    expect(page).not.toMatch(/\{n\.name\}|name: n\.name/);
    expect(page).toContain("n.flag");
    expect(page).toContain("n.region");
    expect(page).toContain('"status.node"');
  });
  it("uses the shared summarizeUptime rule instead of a raw up/total percentage", () => {
    expect(page).toContain("summarizeUptime(withData, today)");
    expect(page).not.toMatch(/\(up \/ tot\)/);
    expect(page).toContain('"status.collecting"');
  });
  it("keeps node health and the customer-server count as separate lines", () => {
    expect(page).toContain("nodes.length > 0 && nodes.every");
    expect(page).toContain('data-testid="status-running"');
    expect(page).toContain('status: "RUNNING", staffOnly: false');
    expect(DICT["status.allOk"].en).toBe("All nodes operational");
    expect(translate("en", "status.running", { running: 2, total: 5 })).toBe("2 of 5 customer servers are online right now.");
  });
  it("shows Collecting data for partial history and rounds a real figure down", () => {
    const today = new Date("2026-12-24T00:00:00Z");
    const row = (back: number, up: number) => ({ day: new Date(today.getTime() - back * 86_400_000), upMinutes: up, totalMinutes: 1440 });
    const few = [0, 1, 2].map((b) => row(b, 1440));
    expect(summarizeUptime(few, today)).toBeNull();
    expect(sampledDays(few)).toBe(3);
    expect(translate("en", "status.collecting", { n: 3, max: 30 })).toBe("Collecting data (3 of 30 days)");
    expect(translate("ar", "status.collecting", { n: 3, max: 30 })).toMatch(/3 من 30/);
    const ok = Array.from({ length: 10 }, (_, b) => row(b, b === 0 ? 1439 : 1440));
    expect(summarizeUptime(ok, today)?.pct).toBe(99.9);
  });
});

describe("demo and onboarding", () => {
  it("the 'From 10 QAR/mo' CTA equals the cheapest default plan", () => {
    const min = monthlyPriceMinor(DEFAULT_PLAN_CONFIG.minRamGb, DEFAULT_PLAN_CONFIG) / 100;
    expect(DICT["demo.deploy"].en).toContain(`From ${min} QAR/mo`);
    expect(DICT["demo.deploy"].ar).toContain(`من ${min} ر.ق/شهر`);
    expect(min * 100).toBe(MIN_ONLINE_PAYMENT);
  });
  it("the always-disabled demo power buttons are explained in EN and AR", () => {
    expect(DICT["demo.sandbox.power"].en).toContain("already running");
    expect(DICT["demo.sandbox.power"].ar).toContain("يعمل بالفعل");
    expect(read("src/components/demo/demo-chrome.tsx")).toContain("title={why}");
  });
  it("getting-started names the real Start button", () => {
    expect(read("src/components/dashboard/getting-started.tsx")).toContain("dash.gs.step${n}.b");
    expect(read("src/lib/i18n-app-dash.ts")).toContain("press the Start button");
    expect(read("src/components/panel/header.tsx")).toContain("bg-accent-primary text-accent-text");
  });
  it("a recommended player range never exceeds the plan's slots", () => {
    for (const per of [1, 2, 5, 10]) {
      for (let gb = 1; gb <= 24; gb++) {
        const cfg = { maxPlayersPerGb: per };
        const slots = maxPlayersForRam(gb, cfg);
        const g = capacityGuidance(gb, cfg);
        expect(g.players[1], `${gb}GB x${per}`).toBeLessThanOrEqual(slots);
        const range = /^Best for (.+?) (?:players|friends)/.exec(workloadFor(gb, cfg).en)?.[1];
        if (range) expect(Math.max(...[...range.matchAll(/\d+/g)].map((m) => Number(m[0]))), `${gb}GB x${per}`).toBeLessThanOrEqual(Math.max(slots, 2));
      }
    }
    expect(workloadFor(8, { maxPlayersPerGb: 2 }).en).toBe("Best for 15–16 players, BoxPvP & 30+ plugins");
    expect(workloadFor(6, { maxPlayersPerGb: 2 }).en).toBe("Best for up to 12 players, BoxPvP & 30+ plugins");
    expect(workloadFor(8).en).toContain("15–35");
  });
});

describe("discord invite", () => {
  it("fresh installs seed the real invite; the placeholder hint matches; no runtime fallback", () => {
    expect(read("prisma/seed-core.ts")).toContain('discordInviteUrl: "https://discord.gg/driftpvp"');
    expect(read("src/components/admin/appearance-builder.tsx")).toContain('placeholder="https://discord.gg/driftpvp"');
    expect(read("src/actions/topup-requests.ts")).not.toContain("discord.gg/driftpvp");
    expect(read("src/lib/settings.ts")).not.toContain("discord.gg");
  });
});

describe("promo bar, presets, search, audit", () => {
  it("the promo bar only shows a legacy code that is live", () => {
    const src = read("src/lib/promo-bar.ts");
    expect(src).toContain("!isPromoLive(promo, now)) return null");
    expect(src).toContain("if (!promo ||");
  });
  it("preset list pluralises and the empty state is explicit", () => {
    const src = read("src/components/admin/preset-builder.tsx");
    expect(src).toContain('p.items.length === 1 ? "1 item"');
    expect(src).not.toContain("{p.items.length} items ·");
    expect(src).toContain('data-testid="preset-empty"');
    expect(src).toContain("No items in this preset yet");
  });
  it("breadcrumbs know the top-ups segment", () => {
    expect(read("src/lib/command-search.ts")).toContain('topups: "Top-ups"');
  });
  it("audit details are collapsed pretty JSON with a truncated preview, and IPs are masked per role", () => {
    const src = read("src/app/admin/audit/page.tsx");
    expect(src).toContain("<details");
    expect(src).toContain("JSON.stringify(r.details, null, 2)");
    expect(src).toContain("maskIp(r.ip, perms)");
    expect(src).not.toContain("{r.ip ?? \"\"}");
    expect(auditDetailsPreview({ a: "x".repeat(200) }).length).toBe(80);
    expect(auditDetailsPreview({ a: 1 })).toBe('{"a":1}');
    expect(auditDetailsPreview({ name: "Lobby", slug: null, archived: false })).toBe('{"name":"Lobby","archived":false}');
    expect(auditDetailsPreview({ slug: null })).toBe("—");
    expect(auditDetailsPreview(null)).toBe("—");
    expect(maskIp("203.0.113.9", ALL_PERMISSIONS)).toBe("203.0.113.9");
    expect(maskIp("203.0.113.9", NO_PERMISSIONS)).toBe("***.***.***.***");
  });
});

describe("review fixes", () => {
  const OLD = "NVMe storage, setup in seconds, one-click modpacks and a full control panel. Top up your wallet online and you are ready.";
  const hero = (subtitle: string) => [{ id: "h", type: "HeroBanner", visible: true, props: { subtitle } }];
  it("a stored old hero subtitle is upgraded once, idempotently, and Arabic visitors get the Arabic default", () => {
    const fresh = defaultSectionProps("HeroBanner").subtitle as string;
    const out = parseSections(hero(OLD));
    expect(out.find((x) => x.type === "HeroBanner")!.props.subtitle).toBe(fresh);
    expect(parseSections(out)).toEqual(out);
    const ar = localizeSections(out, null, "ar").find((x) => x.type === "HeroBanner")!;
    expect(ar.props.subtitle).toBe(DEFAULT_SECTION_AR.HeroBanner.subtitle);
  });
  it("admin-edited hero text is left alone", () => {
    const custom = "My own hero text. Top up your wallet online and you are ready.";
    expect(parseSections(hero(custom)).find((x) => x.type === "HeroBanner")!.props.subtitle).toBe(custom);
  });
  it("/status has a neutral zero-node state and a stable node order", () => {
    const page = read("src/app/(store)/status/page.tsx");
    expect(page).toContain('nodes.length === 0 ? t(lang, "status.noNodes")');
    expect(DICT["status.noNodes"].en).toBe("No nodes are reporting yet");
    expect(DICT["status.noNodes"].ar).toMatch(/[\u0600-\u06FF]/);
    expect(page).toContain('orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }]');
    expect(page).not.toMatch(/\(_, i\) => \{\s*const d/);
  });
  it("workloadFor agrees singular and plural for tiny slot counts", () => {
    expect(workloadFor(1, { maxPlayersPerGb: 1 }).en).toBe("Best for up to 1 friend & Vanilla/Paper SMP");
    expect(workloadFor(2, { maxPlayersPerGb: 1 }).en).toBe("Best for up to 2 friends & Vanilla/Paper SMP");
    expect(workloadFor(5, { maxPlayersPerGb: 0.2 }).en).toBe("Best for up to 1 player, BoxPvP & 30+ plugins");
  });
  it("audit preview never splits a surrogate pair", () => {
    const p = auditDetailsPreview({ a: "😀".repeat(100) }, 10);
    expect(Array.from(p)).toHaveLength(10);
    expect(p).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
    expect(p.endsWith("…")).toBe(true);
  });
});
