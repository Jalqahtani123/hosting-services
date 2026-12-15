/**
 * Staff permission model (pure — shared by server enforcement, the admin UI and unit tests).
 * ADMIN has every flag; USER has none; STAFF has exactly what the Admin granted.
 */

export type StaffPresetKey = "TICKET_HELPER" | "SERVER_TECHNICIAN" | "NETWORK_MODERATOR" | "CUSTOM";

export interface StaffPermissionSet {
  presetName: StaffPresetKey;
  // Group 1: Customer Privacy & Data Visibility
  canViewCustomerEmail: boolean;
  canViewWalletBalances: boolean;
  canViewServerIpAndSftp: boolean;
  // Group 2: Support & Top-Up Desk
  canViewTickets: boolean;
  canReplyTickets: boolean;
  canManageGraceHolds: boolean;
  /** View receipt images only — NEVER grants QAR credit authority */
  canViewTopUpReceipts: boolean;
  // Group 3: Server & Control Panel Operations
  canViewAllServers: boolean;
  canPowerServers: boolean;
  canSendConsoleCommands: boolean;
  canEditServerFiles: boolean;
  canInspectPlayerInventory: boolean;
  canCloneTemplates: boolean;
  // Group 4: Backend, Crafty & Network Management
  canViewCraftyMonitor: boolean;
  canControlCraftyServers: boolean;
  canManageNetworkShowcase: boolean;
  canBroadcastMaintenance: boolean;
  canViewPortScanner: boolean;
}

export type PermissionKey = Exclude<keyof StaffPermissionSet, "presetName">;

export const PERMISSION_GROUPS: { title: string; keys: { key: PermissionKey; label: string; help: string }[] }[] = [
  {
    title: "Customer privacy & data",
    keys: [
      { key: "canViewCustomerEmail", label: "See customer emails", help: "Otherwise emails show as a***@domain" },
      { key: "canViewWalletBalances", label: "See wallet balances & revenue", help: "Otherwise shown as “Hidden by Admin”" },
      { key: "canViewServerIpAndSftp", label: "See server IPs & SFTP details", help: "Otherwise the IP is masked; the port stays visible" },
    ],
  },
  {
    title: "Support & top-up desk",
    keys: [
      { key: "canViewTickets", label: "View support tickets", help: "Support desk access" },
      { key: "canReplyTickets", label: "Reply to tickets", help: "Post replies and change ticket status" },
      { key: "canManageGraceHolds", label: "Manage world backup holds", help: "Archive worlds for unpaid servers" },
      { key: "canViewTopUpReceipts", label: "View top-up receipts", help: "See receipt images — crediting wallets stays Admin-only" },
    ],
  },
  {
    title: "Servers & control panel",
    keys: [
      { key: "canViewAllServers", label: "View all customer servers", help: "Servers board and every server's panel (read-only without the rights below)" },
      { key: "canPowerServers", label: "Start / stop / restart servers", help: "Power buttons on any server" },
      { key: "canSendConsoleCommands", label: "Send console commands", help: "Console, quick commands and player actions" },
      { key: "canEditServerFiles", label: "Edit server files", help: "Files, properties, plugins, backups and worlds" },
      { key: "canInspectPlayerInventory", label: "Inspect & edit player inventories", help: "Inventory and Ender Chest editor" },
      { key: "canCloneTemplates", label: "Save servers as templates", help: "Creates hidden store presets" },
    ],
  },
  {
    title: "Backend, Crafty & network",
    keys: [
      { key: "canViewCraftyMonitor", label: "View Crafty fleet monitor", help: "Live status of every Crafty server" },
      { key: "canControlCraftyServers", label: "Control Crafty servers", help: "Power and console for Crafty-hosted servers" },
      { key: "canManageNetworkShowcase", label: "Manage network showcase", help: "Edit the Velocity / Lobby / Practice … cards" },
      { key: "canBroadcastMaintenance", label: "Broadcast maintenance messages", help: "/say to every server on a node" },
      { key: "canViewPortScanner", label: "View port & server map", help: "Port scanner across database, Crafty and Docker" },
    ],
  },
];

export const PERMISSION_KEYS: PermissionKey[] = PERMISSION_GROUPS.flatMap((g) => g.keys.map((k) => k.key));

function build(on: PermissionKey[], presetName: StaffPresetKey): StaffPermissionSet {
  const set = { presetName } as StaffPermissionSet;
  for (const k of PERMISSION_KEYS) set[k] = on.includes(k);
  return set;
}

export const NO_PERMISSIONS: StaffPermissionSet = build([], "CUSTOM");
export const ALL_PERMISSIONS: StaffPermissionSet = build(PERMISSION_KEYS, "CUSTOM");

export const STAFF_PRESETS: Record<Exclude<StaffPresetKey, "CUSTOM">, { label: string; description: string; permissions: StaffPermissionSet }> = {
  TICKET_HELPER: {
    label: "Ticket helper",
    description: "Answers tickets and checks receipts. No customer emails, wallets or server controls.",
    permissions: build(["canViewTickets", "canReplyTickets", "canManageGraceHolds", "canViewTopUpReceipts"], "TICKET_HELPER"),
  },
  SERVER_TECHNICIAN: {
    label: "Server technician",
    description: "Fixes servers: power, console, files, inventories, templates, Crafty and ports. No emails or wallets.",
    permissions: build(
      ["canViewAllServers", "canPowerServers", "canSendConsoleCommands", "canEditServerFiles", "canInspectPlayerInventory", "canCloneTemplates", "canViewCraftyMonitor", "canViewPortScanner"],
      "SERVER_TECHNICIAN",
    ),
  },
  NETWORK_MODERATOR: {
    label: "Network moderator",
    description: "Runs the public network showcase and maintenance broadcasts, helps in tickets.",
    permissions: build(["canManageNetworkShowcase", "canBroadcastMaintenance", "canViewTickets", "canReplyTickets", "canViewAllServers"], "NETWORK_MODERATOR"),
  },
};

/** Stored JSON → a complete permission set (unknown keys dropped, missing flags false). */
export function normalizePermissions(raw: unknown): StaffPermissionSet {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const preset = typeof src.presetName === "string" && ["TICKET_HELPER", "SERVER_TECHNICIAN", "NETWORK_MODERATOR", "CUSTOM"].includes(src.presetName) ? (src.presetName as StaffPresetKey) : "CUSTOM";
  const set = { presetName: preset } as StaffPermissionSet;
  for (const k of PERMISSION_KEYS) set[k] = src[k] === true;
  return set;
}

export function permissionsFor(user: { role: string; staffPermissions?: unknown; isActive?: boolean } | null | undefined): StaffPermissionSet {
  if (!user || user.isActive === false) return NO_PERMISSIONS;
  if (user.role === "ADMIN") return ALL_PERMISSIONS;
  if (user.role === "STAFF") return normalizePermissions(user.staffPermissions);
  return NO_PERMISSIONS;
}

/* ───────────── Server-side DTO masking (applied before data reaches React) ───────────── */

export function maskEmailForStaff(email: string, perms: StaffPermissionSet): string {
  if (perms.canViewCustomerEmail) return email;
  const at = email.indexOf("@");
  if (at < 1) return "***";
  return `${email[0]}***@${email.slice(at + 1)}`;
}

/** null = hidden (UI shows a “Hidden by Admin” badge). */
export function maskWalletForStaff(balance: number, perms: StaffPermissionSet): number | null {
  return perms.canViewWalletBalances ? balance : null;
}

export function maskHostIpForStaff(ip: string | null | undefined, port: number | null | undefined, perms: StaffPermissionSet): string {
  const p = port ?? "";
  if (perms.canViewServerIpAndSftp) return ip ? `${ip}${p !== "" ? `:${p}` : ""}` : `${p}`;
  return `***.***.***.***${p !== "" ? `:${p}` : ""}`;
}

export function maskIp(ip: string | null | undefined, perms: StaffPermissionSet): string | null {
  if (!ip) return ip ?? null;
  return perms.canViewServerIpAndSftp ? ip : "***.***.***.***";
}

/* ───────────── Single-admin lock ───────────── */

export const SECOND_ADMIN_ERROR = "403 Forbidden: Creation of additional ADMIN accounts is permanently disabled";

/** Roles an Admin may assign to someone else. ADMIN is never assignable. */
export const ASSIGNABLE_ROLES = ["USER", "STAFF"] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export function assertAssignableRole(role: string): asserts role is AssignableRole {
  if (role === "ADMIN") throw new ForbiddenError(SECOND_ADMIN_ERROR);
  if (!(ASSIGNABLE_ROLES as readonly string[]).includes(role)) throw new ForbiddenError("403 Forbidden: Unknown role");
}

export class ForbiddenError extends Error {
  readonly status = 403;
}
