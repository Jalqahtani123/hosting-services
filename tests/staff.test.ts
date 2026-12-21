import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, NO_PERMISSIONS, PERMISSION_KEYS, SECOND_ADMIN_ERROR, STAFF_PRESETS, assertAssignableRole } from "@/lib/rbac-types";
import { detectPreset, parseStaffCreateInput, passwordFromBytes, permissionsForPreset, sanitizePresetOrder, togglePermission } from "@/lib/staff-input";
import { buildUserDetail, buildUserRow, totalSpent, type UserDetailSource } from "@/lib/user-dto";

const base = { displayName: "Sara", staffTitle: "Support lead", email: "  Sara@Example.COM ", password: "correct-horse-1", presetName: "TICKET_HELPER", permissions: {} };

describe("staff creation input", () => {
  it("accepts a valid payload, lowercases the email and normalizes permissions", () => {
    const r = parseStaffCreateInput({ ...base, permissions: STAFF_PRESETS.TICKET_HELPER.permissions });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.email).toBe("sara@example.com");
    expect(r.data.permissions.canReplyTickets).toBe(true);
    expect(r.data.permissions.canViewCustomerEmail).toBe(false);
    expect(Object.keys(r.data.permissions)).toHaveLength(PERMISSION_KEYS.length + 1);
  });

  it("rejects role ADMIN (and any non-STAFF role) with the single-admin error", () => {
    for (const role of ["ADMIN", "USER", "admin"]) {
      const r = parseStaffCreateInput({ ...base, role });
      expect(r).toMatchObject({ ok: false, error: SECOND_ADMIN_ERROR, forbidden: true });
    }
    expect(parseStaffCreateInput({ ...base, role: "STAFF" }).ok).toBe(true);
  });

  it("enforces password length and email format", () => {
    expect(parseStaffCreateInput({ ...base, password: "short" }).ok).toBe(false);
    expect(parseStaffCreateInput({ ...base, email: "nope" }).ok).toBe(false);
    expect(parseStaffCreateInput(null).ok).toBe(false);
  });

  it("assertAssignableRole never allows ADMIN", () => {
    expect(() => assertAssignableRole("ADMIN")).toThrow(SECOND_ADMIN_ERROR);
    expect(() => assertAssignableRole("STAFF")).not.toThrow();
    expect(() => assertAssignableRole("USER")).not.toThrow();
  });
});

describe("preset auto-fill", () => {
  it("fills every flag from the preset and CUSTOM keeps current flags", () => {
    for (const k of ["TICKET_HELPER", "SERVER_TECHNICIAN", "NETWORK_MODERATOR"] as const) {
      expect(permissionsForPreset(k)).toEqual(STAFF_PRESETS[k].permissions);
    }
    const current = permissionsForPreset("SERVER_TECHNICIAN");
    const custom = permissionsForPreset("CUSTOM", current);
    expect(custom.presetName).toBe("CUSTOM");
    expect(custom.canPowerServers).toBe(true);
  });

  it("editing a checkbox switches to CUSTOM; detectPreset recognises exact matches", () => {
    const edited = togglePermission(permissionsForPreset("TICKET_HELPER"), "canViewCustomerEmail", true);
    expect(edited.presetName).toBe("CUSTOM");
    expect(edited.canViewCustomerEmail).toBe(true);
    expect(detectPreset(edited)).toBe("CUSTOM");
    expect(detectPreset(togglePermission(edited, "canViewCustomerEmail", false))).toBe("TICKET_HELPER");
  });
});

describe("helpers", () => {
  it("generates 16 char passwords from random bytes", () => {
    const pw = passwordFromBytes(Uint8Array.from({ length: 16 }, (_, i) => i * 17));
    expect(pw).toHaveLength(16);
    expect(pw).toMatch(/^[A-Za-z0-9!@#$%&*?]+$/);
  });
  it("sanitizes the saved preset order into a full permutation", () => {
    expect(sanitizePresetOrder(["CUSTOM", "bogus", "CUSTOM", "NETWORK_MODERATOR"])).toEqual(["CUSTOM", "NETWORK_MODERATOR", "MAINTENANCE", "SUPPORT", "DEVELOPER", "ADMIN", "TICKET_HELPER", "SERVER_TECHNICIAN"]);
    expect(sanitizePresetOrder("x")).toHaveLength(8);
  });
});

const detailSrc: UserDetailSource = {
  id: "u1", name: "Ali", email: "ali@example.com", image: null, role: "USER", status: "ACTIVE", isActive: true, staffTitle: null, staffPermissions: null,
  walletBalance: 5000, maxOrderAmount: 100, maxWalletCap: 900, discordUsername: "ali#1", providers: ["email"], hasPassword: true, totpEnabled: true, activeSessions: 2,
  createdAt: new Date("2026-01-01T00:00:00Z"), lastLoginAt: null, totalSpent: 1500, servers: [],
  transactions: [{ id: "t1", type: "RENEWAL", amount: -500, balanceAfter: 4500, note: "Renewal", createdAt: new Date("2026-02-01T00:00:00Z"), actor: null }],
};

describe("user DTO masking", () => {
  it("sums only negative purchase-like transactions as lifetime value", () => {
    expect(totalSpent([{ type: "SERVER_PURCHASE", amount: -1000 }, { type: "RENEWAL", amount: -500 }, { type: "UPGRADE", amount: -250 }, { type: "DEPOSIT", amount: 5000 }, { type: "ADMIN_ADJUSTMENT", amount: -300 }, { type: "RENEWAL", amount: 100 }])).toBe(1750);
  });

  it("hides email and wallet from staff without the flags", () => {
    const d = buildUserDetail(detailSrc, NO_PERMISSIONS, false, "root");
    expect(d.email).toBe("a***@example.com");
    expect(d.walletBalance).toBeNull();
    expect(d.totalSpent).toBeNull();
    expect(d.transactions[0].amount).toBeNull();
    expect(d.transactions[0].balanceAfter).toBeNull();
    expect(d.maxOrderAmount).toBeNull();
    expect(d.totpEnabled).toBe(false);
    expect(JSON.stringify(d)).not.toContain("ali@example.com");
  });

  it("shows only what was granted", () => {
    const d = buildUserDetail(detailSrc, { ...NO_PERMISSIONS, canViewCustomerEmail: true }, false, null);
    expect(d.email).toBe("ali@example.com");
    expect(d.walletBalance).toBeNull();
    const w = buildUserDetail(detailSrc, { ...NO_PERMISSIONS, canViewWalletBalances: true }, false, null);
    expect(w.walletBalance).toBe(5000);
    expect(w.totalSpent).toBe(1500);
    expect(w.email).toBe("a***@example.com");
  });

  it("gives the admin everything, including permissions JSON and root flag", () => {
    const d = buildUserDetail({ ...detailSrc, role: "STAFF", staffPermissions: { canViewTickets: true } }, ALL_PERMISSIONS, true, "u1");
    expect(d.email).toBe("ali@example.com");
    expect(d.walletBalance).toBe(5000);
    expect(d.staffPermissions).toEqual({ canViewTickets: true });
    expect(d.isRoot).toBe(true);
    expect(d.maxOrderAmount).toBe(100);
  });

  it("masks list rows the same way", () => {
    const row = { id: "u1", name: "Ali", email: "ali@example.com", role: "USER", status: "ACTIVE", walletBalance: 5000, isActive: true, staffTitle: null, servers: 1, providers: [], createdAt: new Date("2026-01-01T00:00:00Z"), totalSpent: 1500 };
    const masked = buildUserRow(row, NO_PERMISSIONS, false, null);
    expect(masked.email).toBe("a***@example.com");
    expect(masked.walletBalance).toBeNull();
    expect(masked.totalSpent).toBeNull();
    const full = buildUserRow(row, ALL_PERMISSIONS, true, "u1");
    expect(full.walletBalance).toBe(5000);
    expect(full.isRoot).toBe(true);
  });
});
