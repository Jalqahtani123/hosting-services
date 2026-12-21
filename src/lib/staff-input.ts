import { z } from "zod";
import {
  PERMISSION_KEYS,
  SECOND_ADMIN_ERROR,
  STAFF_PRESETS,
  normalizePermissions,
  type PermissionKey,
  type StaffPermissionSet,
  type StaffPresetKey,
} from "./rbac-types";
import { normalizeServerAccess, validateServerAccessInput, type StaffServerAccess } from "./staff-server-access";

/** Pure helpers for the staff-account forms (shared by the creator UI, server actions and unit tests). */

export const STAFF_PRESET_KEYS = ["MAINTENANCE", "SUPPORT", "DEVELOPER", "ADMIN", "TICKET_HELPER", "SERVER_TECHNICIAN", "NETWORK_MODERATOR", "CUSTOM"] as const;

export const MIN_STAFF_PASSWORD = 10;

/** Permission set for a preset name; CUSTOM starts from `current` (or everything off). */
export function permissionsForPreset(preset: StaffPresetKey, current?: StaffPermissionSet): StaffPermissionSet {
  if (preset === "CUSTOM") return { ...normalizePermissions(current ?? {}), presetName: "CUSTOM" };
  return { ...STAFF_PRESETS[preset].permissions };
}

/** Flip one flag. Editing any box leaves the preset, so the result is always CUSTOM. */
export function togglePermission(set: StaffPermissionSet, key: PermissionKey, value: boolean): StaffPermissionSet {
  const next = { ...set, [key]: value, presetName: "CUSTOM" as const };
  // Running commands needs a readable console; hiding the console also removes the command box.
  if (key === "canSendConsoleCommands" && value) next.canViewConsole = true;
  if (key === "canViewConsole" && !value) next.canSendConsoleCommands = false;
  return next;
}

/** If the flags still equal a named preset exactly, report that preset (else CUSTOM). */
export function detectPreset(set: StaffPermissionSet): StaffPresetKey {
  for (const [name, p] of Object.entries(STAFF_PRESETS)) {
    if (PERMISSION_KEYS.every((k) => p.permissions[k] === set[k])) return name as StaffPresetKey;
  }
  return "CUSTOM";
}

export function permissionsEqual(a: StaffPermissionSet, b: StaffPermissionSet): boolean {
  return PERMISSION_KEYS.every((k) => a[k] === b[k]) && a.presetName === b.presetName;
}

const permissionShape = z.object(Object.fromEntries(PERMISSION_KEYS.map((k) => [k, z.boolean().default(false)])) as Record<PermissionKey, z.ZodDefault<z.ZodBoolean>>);

export const staffCreateSchema = z.object({
  displayName: z.string().trim().min(1, "Display name is required").max(60),
  staffTitle: z.string().trim().max(60).default(""),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(MIN_STAFF_PASSWORD, `Password must be at least ${MIN_STAFF_PASSWORD} characters`).max(200),
  presetName: z.enum(STAFF_PRESET_KEYS).default("CUSTOM"),
  permissions: permissionShape.partial().default({}),
  serverAccessMode: z.enum(["NONE", "SELECTED", "ALL"]).default("NONE"),
  allowedServerIds: z.array(z.string().min(1).max(64)).max(2000).default([]),
});

export type StaffCreateInput = {
  displayName: string;
  staffTitle: string;
  email: string;
  password: string;
  presetName: StaffPresetKey;
  permissions: StaffPermissionSet;
  serverAccessMode: StaffServerAccess["serverAccessMode"];
  allowedServerIds: string[];
};

export type StaffInputResult = { ok: true; data: StaffCreateInput } | { ok: false; error: string; forbidden?: boolean };

/**
 * Validates the create-staff payload. A `role` field other than STAFF is rejected with the single-admin
 * error (an attacker-supplied role: "ADMIN" must never reach the database).
 */
export function parseStaffCreateInput(raw: unknown): StaffInputResult {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid input" };
  const role = (raw as Record<string, unknown>).role;
  if (role !== undefined && role !== "STAFF") return { ok: false, error: SECOND_ADMIN_ERROR, forbidden: true };
  const parsed = staffCreateSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const d = parsed.data;
  const permissions = normalizePermissions({ ...d.permissions, presetName: d.presetName });
  const access = normalizeServerAccess(d);
  return { ok: true, data: { displayName: d.displayName, staffTitle: d.staffTitle, email: d.email, password: d.password, presetName: d.presetName, permissions, serverAccessMode: access.serverAccessMode, allowedServerIds: access.allowedServerIds } };
}

/** 16-char strong password from any byte source (the UI passes crypto.getRandomValues). */
const PW_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?";
export function passwordFromBytes(bytes: ArrayLike<number>, length = 16): string {
  let out = "";
  for (let i = 0; i < length; i++) out += PW_CHARS[(bytes[i] ?? 0) % PW_CHARS.length];
  return out;
}

/** Order saved in localStorage (`staffPresetOrder`) → always a permutation of the known presets. */
export function sanitizePresetOrder(saved: unknown): StaffPresetKey[] {
  const all = [...STAFF_PRESET_KEYS] as StaffPresetKey[];
  if (!Array.isArray(saved)) return all;
  const seen = saved.filter((x): x is StaffPresetKey => typeof x === "string" && (all as string[]).includes(x));
  const uniq = [...new Set(seen)];
  return [...uniq, ...all.filter((k) => !uniq.includes(k))];
}

/** Re-export so forms and actions validate the access fields through one place (ids are checked against real servers by the caller). */
export { validateServerAccessInput };
