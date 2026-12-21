import { beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_PERMISSIONS, PERMISSION_KEYS, STAFF_PRESETS, SECOND_ADMIN_ERROR, assertAssignableRole, normalizePermissions, permissionsFor, type PermissionKey } from "@/lib/rbac-types";
import { detectPreset, parseStaffCreateInput, permissionsForPreset } from "@/lib/staff-input";
import { canStaffAccessServer } from "@/lib/staff-server-access";
import { accessFromSet, accessSummaryLine, describeStaffAccess, diffStaffAccess, setAllServers, setServerCards, toggleServerCard, type PreviewServer } from "@/lib/staff-preview";

const on = (key: keyof typeof STAFF_PRESETS) => PERMISSION_KEYS.filter((k) => STAFF_PRESETS[key].permissions[k]);

describe("role presets: exact flag sets", () => {
  it("Maintenance inspects only: no reply, files, settings or kill", () => {
    expect(on("MAINTENANCE").sort()).toEqual(["canPowerServers", "canViewAllServers", "canViewConsole", "canViewTickets"]);
    const p = STAFF_PRESETS.MAINTENANCE.permissions;
    expect([p.canReplyTickets, p.canEditServerFiles, p.canEditServerProperties, p.canKillServer, p.canSendConsoleCommands, p.canCreateTickets]).toEqual([false, false, false, false, false, false]);
  });
  it("Support runs the desk with basic server status and no console or files", () => {
    expect(on("SUPPORT").sort()).toEqual(["canCreateTickets", "canManageGraceHolds", "canReplyTickets", "canViewAllServers", "canViewTickets", "canViewTopUpReceipts"]);
  });
  it("Developer has console, files, properties, backups and power but no tickets", () => {
    expect(on("DEVELOPER").sort()).toEqual(["canEditServerFiles", "canEditServerProperties", "canManageBackupsAndSchedules", "canPowerServers", "canSendConsoleCommands", "canViewAllServers", "canViewConsole"]);
    const p = STAFF_PRESETS.DEVELOPER.permissions;
    expect([p.canViewTickets, p.canReplyTickets, p.canCreateTickets, p.canKillServer]).toEqual([false, false, false, false]);
  });
  it("Admin preset switches every flag on, is labelled, and the role stays STAFF", () => {
    const a = STAFF_PRESETS.ADMIN;
    expect(a.label).toBe("Admin (full staff access)");
    expect(PERMISSION_KEYS.every((k) => a.permissions[k])).toBe(true);
    expect(detectPreset(permissionsForPreset("ADMIN"))).toBe("ADMIN");
    // role is not a flag and cannot become ADMIN through the create payload or assignment
    expect(Object.keys(a.permissions)).not.toContain("role");
    expect(parseStaffCreateInput({ displayName: "A", email: "a@example.com", password: "correct-horse-1", presetName: "ADMIN", role: "ADMIN" })).toMatchObject({ ok: false, forbidden: true, error: SECOND_ADMIN_ERROR });
    expect(() => assertAssignableRole("ADMIN")).toThrow(SECOND_ADMIN_ERROR);
    const created = parseStaffCreateInput({ displayName: "A", email: "a@example.com", password: "correct-horse-1", presetName: "ADMIN", permissions: a.permissions });
    expect(created.ok && created.data.permissions.canCreateTickets).toBe(true);
  });
  it("no preset grants flags that mint money or touch ports (they are not flags at all)", () => {
    expect(PERMISSION_KEYS.some((k) => /Mint|Credit(?!Tickets)|Delete|Archive|Wipe|Reinstall|Port(?!Scanner)|Subdomain|AdminPassword/i.test(k))).toBe(false);
  });
});

describe("normalizePermissions legacy handling", () => {
  it("stored staff without canCreateTickets inherit true; explicit false wins; garbage stays closed", () => {
    expect(normalizePermissions({ presetName: "CUSTOM", canViewTickets: true }).canCreateTickets).toBe(true);
    expect(normalizePermissions({}).canCreateTickets).toBe(true);
    expect(normalizePermissions({ canCreateTickets: false }).canCreateTickets).toBe(false);
    expect(normalizePermissions("garbage").canCreateTickets).toBe(false);
    expect(normalizePermissions(null).canCreateTickets).toBe(false);
    expect(permissionsFor({ role: "USER", staffPermissions: {} }).canCreateTickets).toBe(false);
  });
  it("legacy preset keys still normalize and unknown ones fall back to CUSTOM", () => {
    for (const k of ["TICKET_HELPER", "SERVER_TECHNICIAN", "NETWORK_MODERATOR", "MAINTENANCE", "SUPPORT", "DEVELOPER", "ADMIN"] as const) {
      expect(normalizePermissions({ presetName: k }).presetName).toBe(k);
      expect(normalizePermissions(STAFF_PRESETS[k].permissions)).toEqual(STAFF_PRESETS[k].permissions);
    }
    expect(normalizePermissions({ presetName: "ROOT" }).presetName).toBe("CUSTOM");
    expect(STAFF_PRESETS.TICKET_HELPER.permissions.canCreateTickets).toBe(true);
    expect(permissionsFor({ role: "ADMIN" })).toEqual(ALL_PERMISSIONS);
  });
});

describe("approved-server scoping", () => {
  const staff = (mode: string, ids: string[] = []) => ({ role: "STAFF", serverAccessMode: mode, allowedServerIds: ids });
  it("NONE / SELECTED / ALL / unknown id", () => {
    expect(canStaffAccessServer(staff("NONE"), "a")).toBe(false);
    expect(canStaffAccessServer(staff("SELECTED", ["a"]), "a")).toBe(true);
    expect(canStaffAccessServer(staff("SELECTED", ["a"]), "ghost")).toBe(false);
    expect(canStaffAccessServer(staff("ALL"), "anything")).toBe(true);
    expect(canStaffAccessServer(staff("SELECTED", []), "a")).toBe(false);
  });
  it("cards map to SELECTED + ids, NONE when nothing is allowed, master maps to ALL", () => {
    const ids = ["a", "b", "c"];
    let acc = toggleServerCard({ serverAccessMode: "NONE", allowedServerIds: [] }, ids, "a", true);
    expect(acc).toEqual({ serverAccessMode: "SELECTED", allowedServerIds: ["a"] });
    expect(toggleServerCard(acc, ids, "a", false)).toEqual({ serverAccessMode: "NONE", allowedServerIds: [] });
    expect(setAllServers(true)).toEqual({ serverAccessMode: "ALL", allowedServerIds: [] });
    acc = toggleServerCard(setAllServers(true), ids, "b", false);
    expect(acc).toEqual({ serverAccessMode: "SELECTED", allowedServerIds: ["a", "c"] });
    expect(setServerCards(acc, ids, ["b", "c"], true).allowedServerIds.sort()).toEqual(["a", "b", "c"]);
    expect(setServerCards(acc, ids, ["a", "c"], false)).toEqual({ serverAccessMode: "NONE", allowedServerIds: [] });
    expect(accessFromSet([])).toEqual({ serverAccessMode: "NONE", allowedServerIds: [] });
  });
  it("live summary line", () => {
    expect(accessSummaryLine("Developer", { serverAccessMode: "SELECTED", allowedServerIds: ["a", "b", "c"] }, 12)).toBe("Developer on 3 of 12 servers");
    expect(accessSummaryLine("Developer", setAllServers(true), 12)).toBe("Developer on all 12 servers");
    expect(accessSummaryLine("Support", setAllServers(false), 1)).toBe("Support on no servers");
  });
});

describe("describeStaffAccess", () => {
  const servers: PreviewServer[] = [
    { id: "a", name: "Survival", software: "PAPER", ownerName: "Sam", ownerEmail: "sam@example.com" },
    { id: "b", name: "Proxy", software: "VELOCITY", ownerName: null, ownerEmail: "net@example.com" },
    { id: "c", name: "Hidden", software: "PAPER", ownerName: "Zed", ownerEmail: "z@example.com" },
  ];
  it("lists only approved servers, masks owners and examples, and never allows admin-only powers", () => {
    const p = describeStaffAccess(STAFF_PRESETS.DEVELOPER.permissions, { serverAccessMode: "SELECTED", allowedServerIds: ["a", "b"] }, servers);
    expect(p.servers.map((s) => s.id)).toEqual(["a", "b"]);
    expect(p.servers[1]).toMatchObject({ group: "proxy", owner: "n***@example.com" });
    expect(p.tabs).toEqual(expect.arrayContaining(["Servers board", "Console", "Files & plugins", "Settings", "Backups & schedules"]));
    expect(p.tabs).not.toContain("Tickets");
    expect(p.masked).toEqual({ email: "c***@example.com", wallet: "Hidden by Admin", ip: "***.***.***.***:25565" });
    expect(p.neverAllowed.join(" ")).toMatch(/wallets/);
    expect(p.summary).toBe("2 of 3 servers");
  });
  it("shows no servers without the Servers board flag or with NONE; unmasks only with flags", () => {
    expect(describeStaffAccess(STAFF_PRESETS.DEVELOPER.permissions, { serverAccessMode: "NONE", allowedServerIds: [] }, servers).servers).toEqual([]);
    const noBoard = describeStaffAccess(STAFF_PRESETS.SUPPORT.permissions, { serverAccessMode: "ALL", allowedServerIds: [] }, servers);
    expect(noBoard.tabs).toEqual(expect.arrayContaining(["Tickets", "Top-up receipts"]));
    expect(noBoard.tabs).not.toContain("Console");
    const full = describeStaffAccess(STAFF_PRESETS.ADMIN.permissions, { serverAccessMode: "ALL", allowedServerIds: [] }, servers);
    expect(full.masked).toEqual({ email: "customer@example.com", wallet: "Visible (e.g. 120.00 QAR)", ip: "203.0.113.7:25565" });
    expect(full.servers).toHaveLength(3);
  });
});

describe("diffStaffAccess", () => {
  const none = { serverAccessMode: "NONE" as const, allowedServerIds: [] };
  it("is empty when nothing changed and lists only changed keys otherwise", () => {
    const p = STAFF_PRESETS.SUPPORT.permissions;
    expect(diffStaffAccess({ perms: p, access: none }, { perms: { ...p }, access: { ...none } })).toEqual({});
    const d = diffStaffAccess({ perms: p, access: none }, { perms: STAFF_PRESETS.DEVELOPER.permissions, access: { serverAccessMode: "SELECTED", allowedServerIds: ["a"] } });
    expect(d.preset).toEqual({ from: "SUPPORT", to: "DEVELOPER" });
    expect(d.flags?.canReplyTickets).toEqual({ from: true, to: false });
    expect(d.flags?.canViewConsole).toEqual({ from: false, to: true });
    expect(d.flags?.canViewAllServers).toBeUndefined();
    expect(d.serverAccessMode).toEqual({ from: "NONE", to: "SELECTED" });
    expect(d.allowedServerIds).toEqual({ added: ["a"], removed: [], addedTotal: 1, removedTotal: 0 });
  });
  it("caps id lists but keeps the totals", () => {
    const ids = Array.from({ length: 50 }, (_, i) => `s${i}`);
    const d = diffStaffAccess({ perms: STAFF_PRESETS.SUPPORT.permissions, access: none }, { perms: STAFF_PRESETS.SUPPORT.permissions, access: { serverAccessMode: "SELECTED", allowedServerIds: ids } });
    expect(d.allowedServerIds?.added).toHaveLength(20);
    expect(d.allowedServerIds?.addedTotal).toBe(50);
  });
  it("covers every flag key", () => {
    const flip = { ...STAFF_PRESETS.SUPPORT.permissions } as Record<string, unknown>;
    for (const k of PERMISSION_KEYS as PermissionKey[]) flip[k] = !STAFF_PRESETS.SUPPORT.permissions[k];
    const d = diffStaffAccess({ perms: STAFF_PRESETS.SUPPORT.permissions, access: none }, { perms: flip as never, access: none });
    expect(Object.keys(d.flags ?? {})).toHaveLength(PERMISSION_KEYS.length);
  });
});

const m = vi.hoisted(() => ({ user: { id: "u1", name: "N", email: "n@example.com", role: "USER", staffPermissions: null, discordUsername: null } as Record<string, unknown>, create: vi.fn(), count: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireUser: async () => m.user, isStaff: () => false }));
vi.mock("@/lib/rbac", () => ({ requirePermission: async () => ({ user: m.user }) }));
vi.mock("@/lib/discord", () => ({ notifyDiscord: vi.fn(async () => undefined) }));
vi.mock("@/lib/notify", () => ({ notifyUser: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { ticket: { count: m.count, create: m.create } } }));

describe("createTicket permission", () => {
  const input = { subject: "Help please", category: "SUPPORT" as const, body: "Something broke" };
  beforeEach(() => {
    m.count.mockReset().mockResolvedValue(0);
    m.create.mockReset().mockResolvedValue({ id: 5 });
  });
  it("blocks STAFF without canCreateTickets, allows STAFF with it, and never affects customers", async () => {
    const { createTicket } = await import("@/actions/tickets");
    m.user = { ...m.user, role: "STAFF", staffPermissions: { ...STAFF_PRESETS.DEVELOPER.permissions } };
    const blocked = await createTicket(input);
    expect(blocked.ok).toBe(false);
    expect(m.create).not.toHaveBeenCalled();
    m.user = { ...m.user, role: "STAFF", staffPermissions: { ...STAFF_PRESETS.SUPPORT.permissions } };
    expect((await createTicket(input)).ok).toBe(true);
    m.create.mockClear();
    m.user = { ...m.user, role: "STAFF", staffPermissions: { presetName: "CUSTOM", canViewTickets: true } }; // legacy row: inherits true
    expect((await createTicket(input)).ok).toBe(true);
    m.create.mockClear();
    m.user = { ...m.user, role: "USER", staffPermissions: null };
    expect((await createTicket(input)).ok).toBe(true);
  });
});

describe("stale approved-server ids", () => {
  it("the pure validator still rejects ids that do not exist, so callers must prune deleted servers first", async () => {
    const { validateServerAccessInput } = await import("@/lib/staff-server-access");
    expect(validateServerAccessInput({ serverAccessMode: "SELECTED", allowedServerIds: ["a", "gone"] }, new Set(["a"])).ok).toBe(false);
    expect(validateServerAccessInput({ serverAccessMode: "SELECTED", allowedServerIds: ["a"] }, new Set(["a"]))).toMatchObject({ ok: true, value: { allowedServerIds: ["a"] } });
  });
});
