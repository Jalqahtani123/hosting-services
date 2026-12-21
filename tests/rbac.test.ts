import { describe, expect, it } from "vitest";
import {
  ALL_PERMISSIONS,
  NO_PERMISSIONS,
  PERMISSION_KEYS,
  STAFF_PRESETS,
  SECOND_ADMIN_ERROR,
  ForbiddenError,
  assertAssignableRole,
  maskEmailForStaff,
  maskHostIpForStaff,
  maskIp,
  maskWalletForStaff,
  normalizePermissions,
  permissionsFor,
} from "@/lib/rbac-types";

describe("permission model", () => {
  it("has exactly 25 flags (18 original + 6 split from coarser ones + canCreateTickets)", () => {
    expect(PERMISSION_KEYS).toHaveLength(25);
    expect(new Set(PERMISSION_KEYS).size).toBe(25);
  });
  it("ADMIN gets everything, USER nothing, inactive nothing", () => {
    expect(permissionsFor({ role: "ADMIN" })).toEqual(ALL_PERMISSIONS);
    expect(permissionsFor({ role: "USER", staffPermissions: ALL_PERMISSIONS })).toEqual(NO_PERMISSIONS);
    expect(permissionsFor({ role: "ADMIN", isActive: false })).toEqual(NO_PERMISSIONS);
    expect(permissionsFor(null)).toEqual(NO_PERMISSIONS);
  });
  it("STAFF gets only stored flags; unknown / missing / non-boolean flags are false", () => {
    const p = permissionsFor({ role: "STAFF", staffPermissions: { presetName: "CUSTOM", canViewTickets: true, canPowerServers: "yes", canMintMoney: true } });
    expect(p.canViewTickets).toBe(true);
    expect(p.canPowerServers).toBe(false);
    expect(Object.keys(p)).not.toContain("canMintMoney");
    expect(PERMISSION_KEYS.filter((k) => p[k])).toEqual(["canViewTickets", "canCreateTickets"]); // canCreateTickets: legacy rows inherit true
    expect(normalizePermissions("garbage")).toEqual(NO_PERMISSIONS);
  });
  it("presets match the spec", () => {
    const t = STAFF_PRESETS.TICKET_HELPER.permissions;
    expect([t.canViewTickets, t.canReplyTickets, t.canManageGraceHolds, t.canViewTopUpReceipts]).toEqual([true, true, true, true]);
    expect([t.canViewCustomerEmail, t.canViewWalletBalances, t.canViewServerIpAndSftp, t.canPowerServers, t.canSendConsoleCommands, t.canEditServerFiles]).toEqual([false, false, false, false, false, false]);
    const s = STAFF_PRESETS.SERVER_TECHNICIAN.permissions;
    expect([s.canViewAllServers, s.canPowerServers, s.canSendConsoleCommands, s.canEditServerFiles, s.canInspectPlayerInventory, s.canCloneTemplates, s.canViewCraftyMonitor, s.canViewPortScanner].every(Boolean)).toBe(true);
    expect([s.canViewWalletBalances, s.canViewCustomerEmail]).toEqual([false, false]);
    const n = STAFF_PRESETS.NETWORK_MODERATOR.permissions;
    expect([n.canManageNetworkShowcase, n.canBroadcastMaintenance, n.canViewTickets, n.canReplyTickets, n.canViewAllServers].every(Boolean)).toBe(true);
  });
});

describe("single-admin lock", () => {
  it("never allows assigning ADMIN", () => {
    expect(() => assertAssignableRole("ADMIN")).toThrow(SECOND_ADMIN_ERROR);
    expect(() => assertAssignableRole("ADMIN")).toThrow(ForbiddenError);
    expect(() => assertAssignableRole("OWNER")).toThrow(ForbiddenError);
    expect(() => assertAssignableRole("STAFF")).not.toThrow();
    expect(() => assertAssignableRole("USER")).not.toThrow();
  });
});

describe("server-side data masking", () => {
  const none = NO_PERMISSIONS;
  it("masks emails unless allowed", () => {
    expect(maskEmailForStaff("omar@example.qa", none)).toBe("o***@example.qa");
    expect(maskEmailForStaff("omar@example.qa", ALL_PERMISSIONS)).toBe("omar@example.qa");
    expect(maskEmailForStaff("broken", none)).toBe("***");
  });
  it("hides wallet balances unless allowed", () => {
    expect(maskWalletForStaff(5000, none)).toBeNull();
    expect(maskWalletForStaff(5000, ALL_PERMISSIONS)).toBe(5000);
  });
  it("masks node / SFTP IPs but keeps the port", () => {
    expect(maskHostIpForStaff("204.40.203.20", 25600, none)).toBe("***.***.***.***:25600");
    expect(maskHostIpForStaff("204.40.203.20", 25600, ALL_PERMISSIONS)).toBe("204.40.203.20:25600");
    expect(maskIp("10.0.0.5", none)).toBe("***.***.***.***");
    expect(maskIp(null, none)).toBeNull();
  });
});
