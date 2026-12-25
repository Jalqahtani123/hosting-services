import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { orderRedirectTarget, queryOf, STORE_NAV } from "@/lib/store-routes";
import { DEFAULT_PLAN_CONFIG } from "@/lib/plan-config";
import { builderBreakdown } from "@/lib/builder-limits";
import { EXAMPLE_FORMULA } from "@/lib/builder-limits";
import { clampedRamPct, dedupeNotices, evaluateAlert } from "@/lib/alert-rules";
import { ipLabel } from "@/lib/ip-label";
import { showCraftyTab } from "@/lib/admin-nav";
import { nodeRamAfterPoolSave, poolFromNodes } from "@/lib/ram-pool";
import { normalizeProperties, upsertProperty } from "@/lib/preset-properties";
import { SECTION_LABELS, SECTION_TYPES, defaultHomepageSections, dedupeSingletonSections, parseSections } from "@/lib/sections";
import { findInstalledFile, formatDownloads, formatUpdated, loaderLabel, mapProject, packsFor } from "@/lib/addon-catalog";

const read = (p: string) => readFileSync(p, "utf8");
const count = (src: string, needle: string) => src.split(needle).length - 1;

describe("store routes: /order and /deploy redirect", () => {
  it("bare, RAM and preset requests go to /configure with their query kept", () => {
    expect(orderRedirectTarget({})).toBe("/configure");
    expect(orderRedirectTarget({ ram: "6" })).toBe("/configure?ram=6");
    expect(orderRedirectTarget({ preset: "abc" })).toBe("/configure?preset=abc");
  });
  it("a fixed plan goes to /plans with the query kept", () => {
    expect(orderRedirectTarget({ plan: "pro" })).toBe("/plans?plan=pro");
    expect(orderRedirectTarget({ package: "starter" })).toBe("/plans?package=starter");
  });
  it("array params are preserved as repeated keys", () => {
    expect(orderRedirectTarget({ ram: ["6", "8"] })).toBe("/configure?ram=6&ram=8");
  });
  it("queryOf drops undefined values and returns an empty string for none", () => {
    expect(queryOf({})).toBe("");
    expect(queryOf({ a: undefined })).toBe("");
    expect(queryOf({ a: ["1", "2"], b: "x" })).toBe("?a=1&a=2&b=x");
  });
  it("the storefront nav has exactly the three destinations", () => {
    expect(STORE_NAV.map((n) => n.href)).toEqual(["/", "/plans", "/status"]);
  });
  it("the order and deploy pages only redirect and never render the wizard", () => {
    for (const p of ["src/app/(store)/order/page.tsx", "src/app/(store)/deploy/page.tsx"]) {
      const src = read(p);
      expect(src, p).toMatch(/redirect\(orderRedirectTarget\(/);
      expect(src, p).not.toContain("<OrderWizard");
    }
  });
  it("plans page has no platform features grid and links to /configure", () => {
    const src = read("src/app/(store)/plans/page.tsx");
    expect(src).not.toContain("PlatformFeatures");
    expect(src).not.toContain("Included with every server");
    expect(src).toMatch(/\/configure/);
  });
  it("servers page does not render the network showcase", () => {
    expect(read("src/app/(store)/servers/page.tsx")).not.toContain("<NetworkShowcaseSection");
  });
  it("store layout uses STORE_NAV and no longer links to /order", () => {
    const src = read("src/app/(store)/layout.tsx");
    expect(src).toContain("STORE_NAV");
    expect(src).not.toContain('href="/order"');
  });
});

describe("builder notice: node capacity is explained once", () => {
  const cfg = DEFAULT_PLAN_CONFIG;
  it("with 3 GB free, the RAM row at its max cites node capacity and free RAM", () => {
    const b = builderBreakdown(cfg, 16, 3);
    expect(b.ramMax).toBeLessThan(cfg.maxRamGb);
    const ram = b.rows[0];
    expect(ram.id).toBe("ram");
    expect(ram.atCap).toBe(true);
    expect(ram.capReason).toMatch(/Node capacity, 3 GB free/);
  });
  it("vCPU, disk and players rows carry no capReason when their own cap is not reached", () => {
    const b = builderBreakdown(cfg, 16, 3);
    for (const id of ["vcpu", "disk", "players"]) {
      const row = b.rows.find((r) => r.id === id)!;
      expect(row.capReason, id).toBeFalsy();
      expect(row.atCap, id).toBe(false);
    }
  });
  it("the Node capacity text appears in exactly one row", () => {
    const b = builderBreakdown(cfg, 16, 3);
    const hits = b.rows.filter((r) => r.capReason?.includes("Node capacity"));
    expect(hits).toHaveLength(1);
    expect(hits[0].id).toBe("ram");
  });
  it("an extra at its own cap names that cap, not the node", () => {
    const b = builderBreakdown(EXAMPLE_FORMULA, 6, 3, { extras: { vcpu: 4 } });
    const vcpu = b.rows.find((r) => r.id === "vcpu")!;
    expect(vcpu.capReason).toMatch(/4 cores/);
    expect(vcpu.capReason).not.toMatch(/Node capacity/);
  });
});

describe("alert rules: RAM is clamped and idle servers are exempt", () => {
  it("clampedRamPct never exceeds 100 and is 0 with no limit", () => {
    expect(clampedRamPct(5800, 5120)).toBe(100);
    expect(clampedRamPct(5000, 0)).toBe(0);
    expect(clampedRamPct(5120, 5120)).toBe(100);
    expect(clampedRamPct(-5, 5120)).toBe(0);
  });
  it("an idle server at 111% is not flagged and reads 100%", () => {
    const r = evaluateAlert({ memoryMb: 5680, memoryLimitMb: 5120, tps: 20, players: 0, alertRamPercent: 90, alertTpsBelow: 18 });
    expect(r.ramPct).toBe(100);
    expect(r.highRam).toBe(false);
    expect(r.lowTps).toBe(false);
  });
  it("a busy server at 97% RAM with a 90% threshold is flagged", () => {
    const r = evaluateAlert({ memoryMb: 5000, memoryLimitMb: 5120, tps: 20, players: 5, alertRamPercent: 90, alertTpsBelow: 18 });
    expect(r.highRam).toBe(true);
  });
  it("low TPS flags lowTps and removes the idle exemption", () => {
    const r = evaluateAlert({ memoryMb: 5680, memoryLimitMb: 5120, tps: 10, players: 0, alertRamPercent: 90, alertTpsBelow: 18 });
    expect(r.lowTps).toBe(true);
    expect(r.highRam).toBe(true);
  });
  it("dedupeNotices collapses RAM percentage notices for one server into the newest", () => {
    const list = [
      { id: "a", serverId: "s1", title: "Yay2: RAM is 111% full", createdAt: "2026-12-10T10:00:00Z" },
      { id: "b", serverId: "s1", title: "Yay2: RAM is 109% full", createdAt: "2026-12-12T10:00:00Z" },
      { id: "c", serverId: "s1", title: "Yay2: RAM is 113% full", createdAt: "2026-12-11T10:00:00Z" },
    ];
    const out = dedupeNotices(list);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("b");
  });
  it("dedupeNotices keeps different servers and different subjects", () => {
    const list = [
      { id: "a", serverId: "s1", title: "Yay2: RAM is 111% full", createdAt: "2026-12-10T10:00:00Z" },
      { id: "b", serverId: "s2", title: "Yay2: RAM is 111% full", createdAt: "2026-12-10T10:00:00Z" },
      { id: "c", serverId: "s1", title: "Yay2: TPS is low", createdAt: "2026-12-10T10:00:00Z" },
    ];
    expect(dedupeNotices(list).map((n) => n.id)).toEqual(["a", "b", "c"]);
  });
  it("alerts.ts evaluates through evaluateAlert and skips notifying when an unread warning exists", () => {
    const src = read("src/lib/alerts.ts");
    expect(src).toContain("evaluateAlert");
    expect(src).toMatch(/read:\s*false|readAt:\s*null/);
    expect(src).toMatch(/warning|WARNING/);
  });
  it("the dashboard page dedupes notices", () => {
    expect(read("src/app/dashboard/(main)/page.tsx")).toContain("dedupeNotices");
  });
});

describe("dashboard, wallet and account", () => {
  it("dashboard board renders the deploy-server control once and no old empty-state copy", () => {
    const src = read("src/components/dashboard/dashboard-board.tsx");
    expect(count(src, 'data-testid="deploy-server"')).toBe(1);
    expect(src).not.toContain("Deploy your first server");
    expect(src).not.toContain("Add / Deploy New Server");
  });
  it("wallet page has no PAYMENT_PROOFS and keeps the missing-credit help with a support link", () => {
    const src = read("src/app/dashboard/(main)/wallet/page.tsx");
    expect(src).not.toContain("PAYMENT_PROOFS");
    expect(src).toContain('data-testid="missing-credit-help"');
    expect(src).toContain("/dashboard/support");
  });
  it("ipLabel collapses private, loopback and link-local addresses", () => {
    for (const ip of ["192.168.1.5", "10.0.0.2", "172.17.0.3", "172.16.5.5", "127.0.0.1", "::1", "::ffff:192.168.0.9", "fd00::1"]) {
      expect(ipLabel(ip), ip).toBe("Local / Private Network");
    }
  });
  it("public addresses are returned unchanged, including just outside 172.16/12", () => {
    expect(ipLabel("8.8.8.8")).toBe("8.8.8.8");
    expect(ipLabel("172.32.0.1")).toBe("172.32.0.1");
  });
  it("a missing IP reads as Unknown location", () => {
    expect(ipLabel(null)).toBe("Unknown location");
    expect(ipLabel(undefined)).toBe("Unknown location");
    expect(ipLabel("")).toBe("Unknown location");
  });
  it("account-security uses ipLabel", () => {
    expect(read("src/components/account-security.tsx")).toContain("ipLabel");
  });
});

describe("admin: Crafty tab, sandbox badges and RAM pool", () => {
  it("shows the Crafty tab only for crafty mode, or for pterodactyl when Crafty is configured", () => {
    expect(showCraftyTab("docker", true)).toBe(false);
    expect(showCraftyTab(undefined, true)).toBe(false);
    expect(showCraftyTab("crafty", false)).toBe(true);
    expect(showCraftyTab("pterodactyl", true)).toBe(true);
    expect(showCraftyTab("pterodactyl", false)).toBe(false);
  });
  it("the admin layout gates the Crafty tab with showCraftyTab", () => {
    expect(read("src/app/admin/layout.tsx")).toContain("showCraftyTab");
  });
  it("operations and demo-mode card carry no sandbox badge, and operations no PortMap", () => {
    const ops = read("src/components/admin/operations.tsx");
    expect(ops).not.toContain("SandboxBadge");
    expect(ops).not.toContain("<PortMap");
    expect(read("src/components/admin/demo-mode-card.tsx")).not.toContain("SandboxBadge");
  });
  it("the RAM pool is the sum of nodes and equals the node figure for a single node", () => {
    expect(poolFromNodes([{ maxRamGb: 8 }, { maxRamGb: 16 }])).toBe(24);
    expect(poolFromNodes([{ maxRamGb: -4 }, { maxRamGb: 10 }])).toBe(10);
    expect(nodeRamAfterPoolSave(1, 24)).toBe(24);
    expect(nodeRamAfterPoolSave(2, 24)).toBeNull();
    expect(nodeRamAfterPoolSave(0, 24)).toBeNull();
  });
  it("core and ops actions both write the same RAM figure through the shared helpers", () => {
    expect(read("src/actions/admin/core.ts")).toContain("nodeRamAfterPoolSave");
    expect(read("src/actions/admin/ops.ts")).toContain("poolFromNodes");
  });
  it("the ram_pool_sync migration exists", () => {
    const dir = "prisma/migrations/20261227000100_ram_pool_sync";
    expect(existsSync(dir)).toBe(true);
    expect(existsSync(`${dir}/migration.sql`)).toBe(true);
  });
});

describe("server.properties presets: one value per key", () => {
  it("upsertProperty replaces the existing key and keeps a single entry", () => {
    expect(upsertProperty({ difficulty: "normal" }, "difficulty", "hard")).toEqual({ difficulty: "hard" });
  });
  it("keys are case and whitespace insensitive", () => {
    expect(upsertProperty({ difficulty: "normal" }, "  Difficulty ", "hard")).toEqual({ difficulty: "hard" });
  });
  it("an empty key is ignored and returns the same object", () => {
    const props = { difficulty: "normal" };
    expect(upsertProperty(props, "   ", "hard")).toBe(props);
  });
  it("normalizeProperties collapses duplicate keys, last one wins", () => {
    const out = normalizeProperties({ difficulty: "normal", Difficulty: "hard", pvp: "true" });
    expect(Object.keys(out)).toHaveLength(2);
    expect(out.difficulty).toBe("hard");
    expect(out.pvp).toBe("true");
  });
  it("newlines in values are replaced with spaces", () => {
    expect(normalizeProperties({ motd: "line one\nline two\r" }).motd).toBe("line one line two ");
  });
  it("catalog actions and the preset builder use the helpers", () => {
    expect(read("src/actions/admin/catalog.ts")).toContain("normalizeProperties");
    expect(read("src/components/admin/preset-builder.tsx")).toContain("upsertProperty");
  });
});

describe("homepage sections: platform features grid", () => {
  it("is a section type with its label", () => {
    expect(SECTION_TYPES).toContain("PlatformFeatures");
    expect(SECTION_LABELS.PlatformFeatures).toBe("Interactive Feature Showcase");
  });
  it("sits between NetworkShowcase and the plans strip in the default order", () => {
    const types = defaultHomepageSections().map((s) => s.type);
    expect(types).toEqual(["HeroBanner", "NetworkShowcase", "PlatformFeatures", "PlansStrip", "FaqAccordion"]);
  });
  it("a legacy layout without it gets the grid inserted before the FAQ", () => {
    const legacy = [
      { id: "h", type: "HeroBanner", visible: true, props: {} },
      { id: "n", type: "NetworkShowcase", visible: true, props: {} },
      { id: "f", type: "FaqAccordion", visible: true, props: { items: [] } },
    ];
    const types = parseSections(legacy).map((s) => s.type);
    expect(types).toEqual(["HeroBanner", "NetworkShowcase", "PlatformFeatures", "PlansStrip", "FaqAccordion"]);
  });
  it("a legacy layout without FAQ appends the grid at the end", () => {
    const legacy = [
      { id: "h", type: "HeroBanner", visible: true, props: {} },
      { id: "n", type: "NetworkShowcase", visible: true, props: {} },
    ];
    const types = parseSections(legacy).map((s) => s.type);
    expect(types.slice(-2)).toEqual(["PlatformFeatures", "PlansStrip"]);
  });
  it("a saved hidden grid stays hidden after parsing", () => {
    const saved = [
      { id: "h", type: "HeroBanner", visible: true, props: {} },
      { id: "n", type: "NetworkShowcase", visible: true, props: {} },
      { id: "p", type: "PlatformFeatures", visible: false, props: {} },
      { id: "f", type: "FaqAccordion", visible: true, props: { items: [] } },
    ];
    const grid = parseSections(saved).find((s) => s.type === "PlatformFeatures");
    expect(grid?.visible).toBe(false);
  });
  it("it is a singleton: duplicates collapse to one", () => {
    const list = [
      { type: "PlatformFeatures", visible: false },
      { type: "PlatformFeatures", visible: true },
      { type: "FaqAccordion", visible: true },
    ];
    const out = dedupeSingletonSections(list);
    expect(out.filter((s) => s.type === "PlatformFeatures")).toEqual([{ type: "PlatformFeatures", visible: true }]);
  });
  it("the storefront renders it from the section switch, not a hard-coded splice", () => {
    const src = read("src/components/storefront/sections.tsx");
    expect(src).toContain('case "PlatformFeatures"');
    expect(src).not.toContain('<PlatformFeatures key="platform-features" />');
  });
});

describe("add-on catalog: mapping and formatting", () => {
  it("mapProject keeps icon, author, categories and the update date", () => {
    const p = mapProject({ slug: "luckperms", title: "LuckPerms", description: "Perms", downloads: 185100, icon_url: "https://x/i.png", author: "lucko", date_modified: "2026-03-25T10:00:00Z", categories: ["admin"] });
    expect(p).toEqual({ slug: "luckperms", title: "LuckPerms", description: "Perms", downloads: 185100, icon: "https://x/i.png", author: "lucko", updated: "2026-03-25T10:00:00Z", categories: ["admin"] });
  });
  it("mapProject falls back to updated and tolerates missing fields", () => {
    expect(mapProject({ slug: "a", updated: "2026-01-02T00:00:00Z" }).updated).toBe("2026-01-02T00:00:00Z");
    const bare = mapProject({ slug: "bare" });
    expect(bare).toEqual({ slug: "bare", title: "bare", description: "", downloads: 0, icon: null, author: null, updated: null, categories: [] });
  });
  it("formatDownloads shortens counts", () => {
    expect(formatDownloads(0)).toBe("0");
    expect(formatDownloads(950)).toBe("950");
    expect(formatDownloads(1000)).toBe("1K");
    expect(formatDownloads(185100)).toBe("185.1K");
    expect(formatDownloads(12_400_000)).toBe("12.4M");
  });
  it("formatDownloads stays below M for 999,999 and clamps bad input to 0", () => {
    expect(formatDownloads(999_999)).toBe("999.9K");
    expect(formatDownloads(-5)).toBe("0");
    expect(formatDownloads(NaN)).toBe("0");
  });
  it("formatUpdated renders a UTC date and blanks missing or invalid input", () => {
    expect(formatUpdated("2026-03-25T10:00:00Z")).toBe("Mar 25, 2026");
    expect(formatUpdated(null)).toBe("");
    expect(formatUpdated("garbage")).toBe("");
  });
  it("findInstalledFile matches a jar by slug or title, including disabled copies", () => {
    expect(findInstalledFile({ slug: "luckperms", title: "LuckPerms" }, [{ name: "luckperms-bukkit-5.4.jar" }])?.name).toBe("luckperms-bukkit-5.4.jar");
    expect(findInstalledFile({ slug: "essentialsx", title: "EssentialsX" }, [{ name: "EssentialsX-2.20.jar.disabled" }])?.name).toBe("EssentialsX-2.20.jar.disabled");
    expect(findInstalledFile({ slug: "luckperms", title: "LuckPerms" }, [{ name: "worldedit.jar" }])).toBeUndefined();
  });
  it("loaderLabel maps known loaders and passes unknown ones through", () => {
    expect(loaderLabel("PAPER")).toBe("Paper");
    expect(loaderLabel("NEOFORGE")).toBe("NeoForge");
    expect(loaderLabel("CUSTOM")).toBe("CUSTOM");
  });
});

describe("add-on packs by loader", () => {
  const slugs = (id: string, software: string) => packsFor(software).find((p) => p.id === id)?.slugs;
  it("Paper offers essentials, bedrock and world packs with their exact slugs", () => {
    const ids = packsFor("PAPER").map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(["essentials", "bedrock", "world"]));
    expect(slugs("essentials", "PAPER")).toEqual(["luckperms", "essentialsx", "viaversion", "spark"]);
    expect(slugs("bedrock", "PAPER")).toEqual(["geyser", "floodgate"]);
    expect(slugs("world", "PAPER")).toEqual(["bluemap", "chunky"]);
  });
  it("Fabric offers a performance pack and a pack with simple-voice-chat", () => {
    expect(slugs("fabric-performance", "FABRIC")).toEqual(["fabric-api", "lithium", "ferrite-core", "spark"]);
    expect(packsFor("FABRIC").some((p) => p.slugs.includes("simple-voice-chat"))).toBe(true);
  });
  it("Forge never gets a pack that needs Lithium or Fabric API", () => {
    const forge = packsFor("FORGE");
    expect(forge.length).toBeGreaterThan(0);
    expect(forge.some((p) => p.slugs.includes("lithium") || p.slugs.includes("fabric-api"))).toBe(false);
  });
  it("Vanilla has no packs", () => {
    expect(packsFor("VANILLA")).toEqual([]);
  });
});

describe("add-on UI and actions: structure", () => {
  it("addon cards show icon, counts, version select, install and uninstall, the installed badge and a fallback", () => {
    const src = read("src/components/panel/addon-cards.tsx");
    expect(src).toContain("icon");
    expect(src).toContain("formatDownloads");
    expect(src).toContain("formatUpdated");
    expect(src).toMatch(/<select/);
    expect(src).toContain("Install");
    expect(src).toContain('t("panel.addons.uninstall")');
    expect(src).toContain('t("panel.addons.installed")');
    expect(src).toMatch(/data-testid="[^"]*(icon|fallback)[^"]*"/);
  });
  it("plugins page uses AddonCard with a preview sheet, and no longer offers customer presets", () => {
    const src = read("src/components/panel/plugins.tsx");
    expect(src).toContain("AddonCard");
    expect(src).not.toContain("One-Click Presets");
    expect(src).not.toContain("Install Pack");
    expect(read("src/components/panel/addon-cards.tsx")).toContain("addon-preview");
    expect(read("src/components/panel/addon-grid.tsx")).toContain("md:grid-cols-2");
  });
  it("modrinth search maps hits through mapProject and exposes listAddonVersions", () => {
    const src = read("src/lib/modrinth.ts");
    expect(src).toContain("mapProject");
    expect(src).toMatch(/export (async )?function searchModrinth/);
    expect(src).toMatch(/export (async )?function listAddonVersions/);
  });
  it("installAddon accepts an optional versionId validated by a regex", () => {
    const src = read("src/actions/tools.ts");
    const fn = src.slice(src.indexOf("installAddon"));
    expect(fn).toMatch(/versionId\?*:/);
    expect(fn).toMatch(/versionId[\s\S]{0,300}\.test\(/);
  });
});
