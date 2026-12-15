import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, NO_PERMISSIONS, STAFF_PRESETS } from "@/lib/rbac-types";
import { adminPagesFor, buildCrumbs, flattenGroups, fuzzyScore, groupItems, pageItemsFor, pushRecent, rankItems, searchScopes, type PaletteItem } from "@/lib/command-search";

const item = (id: string, kind: PaletteItem["kind"], label: string, sub?: string): PaletteItem => ({ id, kind, label, sub, href: "/x" });

describe("fuzzyScore", () => {
  it("orders exact > prefix > word > substring > subsequence", () => {
    const q = "wal";
    expect(fuzzyScore("wallet", "wallet")).toBeGreaterThan(fuzzyScore(q, "wallet"));
    expect(fuzzyScore(q, "wallet")).toBeGreaterThan(fuzzyScore(q, "my wallet"));
    expect(fuzzyScore(q, "my wallet")).toBeGreaterThan(fuzzyScore(q, "a-b swallow"));
    expect(fuzzyScore("wlt", "wallet")).toBeGreaterThan(0);
    expect(fuzzyScore("zzz", "wallet")).toBe(0);
    expect(fuzzyScore("", "x")).toBe(1);
  });
});

describe("rankItems / groupItems", () => {
  const items = [item("1", "server", "DriftPVP Practice"), item("2", "page", "Wallet"), item("3", "ticket", "#4 Wallet top-up"), item("4", "page", "Support")];
  it("filters and ranks", () => {
    const r = rankItems(items, "wallet");
    expect(r.map((x) => x.id)).toEqual(["2", "3"]);
    expect(rankItems(items, "drift")[0].id).toBe("1");
    expect(rankItems(items, "qqq")).toEqual([]);
  });
  it("groups in a fixed order and flattens consistently", () => {
    const g = groupItems(items);
    expect(g.map((x) => x.kind)).toEqual(["page", "server", "ticket"]);
    expect(flattenGroups(g).map((x) => x.id)).toEqual(["2", "4", "1", "3"]);
  });
  it("keeps recents unique and capped", () => {
    let r: PaletteItem[] = [];
    for (let i = 0; i < 9; i++) r = pushRecent(r, item(String(i), "page", "p" + i));
    r = pushRecent(r, item("5", "page", "p5"));
    expect(r).toHaveLength(6);
    expect(r[0].id).toBe("5");
    expect(new Set(r.map((x) => x.id)).size).toBe(6);
  });
});

describe("role-filtered navigation (mirrors the admin sidebar)", () => {
  it("customers get no admin pages", () => {
    expect(adminPagesFor({ role: "USER", perms: NO_PERMISSIONS })).toEqual([]);
    expect(pageItemsFor({ role: "USER", perms: NO_PERMISSIONS }).every((p) => p.sub === "Dashboard")).toBe(true);
  });
  it("admin sees everything", () => {
    const hrefs = adminPagesFor({ role: "ADMIN", perms: ALL_PERMISSIONS }).map((p) => p.href);
    expect(hrefs).toContain("/admin/audit");
    expect(hrefs).toContain("/admin/ports");
  });
  it("staff only see permitted, non admin-only pages", () => {
    const hrefs = adminPagesFor({ role: "STAFF", perms: STAFF_PRESETS.TICKET_HELPER.permissions }).map((p) => p.href);
    expect(hrefs).toContain("/admin");
    expect(hrefs).toContain("/admin/tickets");
    expect(hrefs).not.toContain("/admin/plans");
    expect(hrefs).not.toContain("/admin/crafty");
  });
  it("search scopes follow permissions", () => {
    expect(searchScopes({ role: "USER", perms: NO_PERMISSIONS })).toEqual({ allServers: false, allTickets: false, modes: false, users: false });
    expect(searchScopes({ role: "ADMIN", perms: ALL_PERMISSIONS })).toEqual({ allServers: true, allTickets: true, modes: true, users: true });
    const s = searchScopes({ role: "STAFF", perms: STAFF_PRESETS.TICKET_HELPER.permissions });
    expect(s.allTickets).toBe(true);
    expect(s.modes).toBe(false);
  });
});

describe("buildCrumbs", () => {
  it("names the server id and links parents", () => {
    const c = buildCrumbs("/dashboard/servers/abc123", { abc123: "DriftPVP Practice" }, "files");
    expect(c.map((x) => x.label)).toEqual(["Dashboard", "Servers", "DriftPVP Practice", "Files"]);
    expect(c[1].href).toBe("/dashboard");
    expect(c[2].href).toBeTruthy();
    expect(c[3].href).toBeUndefined();
  });
  it("never links segments that have no page (would 404 on prefetch)", () => {
    const c = buildCrumbs("/admin/users/ckx123abc/view");
    expect(c.map((x) => x.href)).toEqual(["/admin", "/admin/users", undefined, undefined]);
    expect(buildCrumbs("/admin/reports/monthly").map((x) => x.href)).toEqual(["/admin", undefined, undefined]);
  });
  it("last crumb is not a link", () => {
    const c = buildCrumbs("/admin/tickets");
    expect(c.map((x) => x.label)).toEqual(["Admin", "Tickets"]);
    expect(c[1].href).toBeUndefined();
  });
});
