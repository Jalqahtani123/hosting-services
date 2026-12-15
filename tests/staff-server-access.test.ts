import { describe, expect, it } from "vitest";
import { canStaffAccessServer, hasAllServers, normalizeServerAccess, staffServerFilter, validateServerAccessInput } from "@/lib/staff-server-access";
import { scopePortRows } from "@/lib/port-scan-scope";
import { normalizePermissions, STAFF_PRESETS, PERMISSION_KEYS, permissionsFor } from "@/lib/rbac-types";
import { togglePermission } from "@/lib/staff-input";
import type { PortRow } from "@/lib/port-scan-core";

const staff = (mode: string, ids: string[] = []) => ({ role: "STAFF", isActive: true, serverAccessMode: mode, allowedServerIds: ids });

describe("staff server access helper", () => {
  it("NONE sees nothing, even a real server", () => {
    expect(canStaffAccessServer(staff("NONE"), "s1")).toBe(false);
    expect(staffServerFilter(staff("NONE"))).toEqual({ id: { in: [] } });
  });
  it("SELECTED sees only the assigned servers; unassigned reads as no access", () => {
    const u = staff("SELECTED", ["s1", "s2"]);
    expect(canStaffAccessServer(u, "s1")).toBe(true);
    expect(canStaffAccessServer(u, "s3")).toBe(false);
    expect(staffServerFilter(u)).toEqual({ id: { in: ["s1", "s2"] } });
    expect(hasAllServers(u)).toBe(false);
  });
  it("ALL and ADMIN are unrestricted", () => {
    expect(staffServerFilter(staff("ALL"))).toEqual({});
    expect(canStaffAccessServer(staff("ALL"), "anything")).toBe(true);
    expect(staffServerFilter({ role: "ADMIN" })).toEqual({});
    expect(hasAllServers({ role: "ADMIN" })).toBe(true);
  });
  it("customers, missing users and switched-off staff get nothing", () => {
    expect(canStaffAccessServer({ role: "USER", serverAccessMode: "ALL" }, "s1")).toBe(false);
    expect(canStaffAccessServer(null, "s1")).toBe(false);
    expect(canStaffAccessServer({ ...staff("ALL"), isActive: false }, "s1")).toBe(false);
  });
  it("unknown modes fall back to NONE and ids are cleaned", () => {
    expect(normalizeServerAccess({ serverAccessMode: "EVERYTHING", allowedServerIds: ["a"] })).toEqual({ serverAccessMode: "NONE", allowedServerIds: [] });
    expect(normalizeServerAccess({ serverAccessMode: "SELECTED", allowedServerIds: ["a", "a", " b ", 3, ""] })).toEqual({ serverAccessMode: "SELECTED", allowedServerIds: ["a", "b"] });
    expect(normalizeServerAccess(undefined).serverAccessMode).toBe("NONE");
  });
  it("validates stored ids against existing servers", () => {
    const existing = new Set(["a", "b"]);
    expect(validateServerAccessInput({ serverAccessMode: "SELECTED", allowedServerIds: ["a", "zzz"] }, existing)).toMatchObject({ ok: false });
    expect(validateServerAccessInput({ serverAccessMode: "SELECTED", allowedServerIds: ["a"] }, existing)).toEqual({ ok: true, value: { serverAccessMode: "SELECTED", allowedServerIds: ["a"] } });
    expect(validateServerAccessInput({ serverAccessMode: "ALL", allowedServerIds: ["zzz"] }, existing)).toEqual({ ok: true, value: { serverAccessMode: "ALL", allowedServerIds: [] } });
    expect(validateServerAccessInput({ serverAccessMode: "BOTH" }, existing)).toMatchObject({ ok: false });
  });
});

describe("port rows scoped to staff", () => {
  const rows: PortRow[] = [
    { port: 25600, protocol: "tcp", zone: "customer", conflict: true, claims: [{ port: 25600, protocol: "tcp", source: "database", label: "mine", serverId: "s1" }, { port: 25600, protocol: "tcp", source: "docker", label: "other", serverId: "s9" }] },
    { port: 25601, protocol: "tcp", zone: "customer", conflict: false, claims: [{ port: 25601, protocol: "tcp", source: "database", label: "theirs", serverId: "s9" }] },
  ];
  it("drops unassigned servers and their labels", () => {
    const out = scopePortRows(rows, { id: { in: ["s1"] } });
    expect(out).toHaveLength(1);
    expect(out[0].claims.map((c) => c.label)).toEqual(["mine"]);
  });
  it("leaves unrestricted viewers alone", () => expect(scopePortRows(rows, {})).toBe(rows));
});

describe("split permission flags keep old staff access", () => {
  const legacy = { presetName: "CUSTOM", canViewAllServers: true, canPowerServers: true, canSendConsoleCommands: true, canEditServerFiles: true, canInspectPlayerInventory: true };
  it("new flags inherit from the coarse flag they were split from", () => {
    const p = normalizePermissions(legacy);
    expect([p.canKillServer, p.canViewConsole, p.canManagePlayers, p.canOpPlayers, p.canEditServerProperties, p.canManageBackupsAndSchedules]).toEqual([true, true, true, true, true, true]);
  });
  it("a legacy view-only staff member gains nothing", () => {
    const p = normalizePermissions({ canViewAllServers: true });
    for (const k of ["canKillServer", "canViewConsole", "canManagePlayers", "canOpPlayers", "canEditServerProperties", "canManageBackupsAndSchedules"] as const) expect(p[k]).toBe(false);
  });
  it("explicit values win over inheritance", () => {
    const p = normalizePermissions({ ...legacy, canKillServer: false, canOpPlayers: false });
    expect(p.canKillServer).toBe(false);
    expect(p.canOpPlayers).toBe(false);
    expect(p.canPowerServers).toBe(true);
  });
  it("running commands implies viewing the console; the toggle helper keeps them consistent", () => {
    expect(normalizePermissions({ canSendConsoleCommands: true, canViewConsole: false }).canViewConsole).toBe(true);
    const on = togglePermission(normalizePermissions({}), "canSendConsoleCommands", true);
    expect(on.canViewConsole).toBe(true);
    const off = togglePermission(on, "canViewConsole", false);
    expect(off.canSendConsoleCommands).toBe(false);
  });
  it("presets stay valid and ADMIN-only powers are not flags", () => {
    expect(STAFF_PRESETS.SERVER_TECHNICIAN.permissions.canKillServer).toBe(true);
    expect(STAFF_PRESETS.TICKET_HELPER.permissions.canKillServer).toBe(false);
    expect(PERMISSION_KEYS.some((k) => /wallet(?!Balances)|Delete|Wipe|Reinstall|Mint/i.test(k))).toBe(false);
    expect(permissionsFor({ role: "ADMIN" }).canKillServer).toBe(true);
  });
});
