/**
 * Staff permission model (pure — shared by server enforcement, the admin UI and unit tests).
 * ADMIN has every flag; USER has none; STAFF has exactly what the Admin granted.
 */

/** MAINTENANCE / SUPPORT / DEVELOPER / ADMIN are the current role presets; the first three are legacy keys kept so stored rows still normalize. */
export type StaffPresetKey = "MAINTENANCE" | "SUPPORT" | "DEVELOPER" | "ADMIN" | "TICKET_HELPER" | "SERVER_TECHNICIAN" | "NETWORK_MODERATOR" | "CUSTOM";

export const STAFF_PRESET_NAMES: readonly StaffPresetKey[] = ["MAINTENANCE", "SUPPORT", "DEVELOPER", "ADMIN", "TICKET_HELPER", "SERVER_TECHNICIAN", "NETWORK_MODERATOR", "CUSTOM"];

export interface StaffPermissionSet {
  presetName: StaffPresetKey;
  // Group 1: Customer Privacy & Data Visibility
  canViewCustomerEmail: boolean;
  canViewWalletBalances: boolean;
  canViewServerIpAndSftp: boolean;
  // Group 2: Support & top-up desk
  canViewTickets: boolean;
  canReplyTickets: boolean;
  /** Open new tickets from their own account (legacy stored staff without the key inherit true) */
  canCreateTickets: boolean;
  canManageGraceHolds: boolean;
  /** View receipt images only — NEVER grants QAR credit authority */
  canViewTopUpReceipts: boolean;
  // Group 3: Server & Control Panel Operations (WHICH servers is set by serverAccessMode / allowedServerIds)
  /** Opens the Servers board and the panels of the servers the staff member is assigned to */
  canViewAllServers: boolean;
  /** Start / stop / restart (kill is separate) */
  canPowerServers: boolean;
  /** Force-kill the process (split from canPowerServers) */
  canKillServer: boolean;
  /** Read the live console (split from canSendConsoleCommands) */
  canViewConsole: boolean;
  /** Run console commands */
  canSendConsoleCommands: boolean;
  /** server.properties, MOTD, startup and other settings (split from canEditServerFiles) */
  canEditServerProperties: boolean;
  /** Plugins, mods and the file manager */
  canEditServerFiles: boolean;
  /** Kick / ban / whitelist (split from canSendConsoleCommands) */
  canManagePlayers: boolean;
  /** Grant or remove OP (split from canSendConsoleCommands) */
  canOpPlayers: boolean;
  /** Inventory and Ender Chest editor */
  canInspectPlayerInventory: boolean;
  /** Backups, restores and scheduled tasks (split from canEditServerFiles) */
  canManageBackupsAndSchedules: boolean;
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
      { key: "canCreateTickets", label: "Create tickets", help: "Open tickets from their own account (customers are unaffected)" },
      { key: "canManageGraceHolds", label: "Manage world backup holds", help: "Archive worlds for unpaid servers" },
      { key: "canViewTopUpReceipts", label: "View top-up receipts", help: "See receipt images, crediting wallets stays Admin-only" },
    ],
  },
  {
    title: "Servers: access & power",
    keys: [
      { key: "canViewAllServers", label: "Open the Servers board & panels", help: "Which servers is chosen under “Server access” (None / Selected / All)" },
      { key: "canPowerServers", label: "Start / stop / restart", help: "Power buttons on the servers they can access" },
      { key: "canKillServer", label: "Kill server", help: "Force-stop the process (last resort)" },
    ],
  },
  {
    title: "Servers: console",
    keys: [
      { key: "canViewConsole", label: "View console", help: "Read the live console output" },
      { key: "canSendConsoleCommands", label: "Run console commands", help: "Send commands, quick commands and the profiler" },
    ],
  },
  {
    title: "Servers: settings & files",
    keys: [
      { key: "canEditServerProperties", label: "Edit server properties", help: "server.properties, MOTD, startup, Java and world settings" },
      { key: "canEditServerFiles", label: "Manage plugins & files", help: "File manager, plugins, mods and SFTP (wipe / reinstall stay with the owner and the Admin)" },
      { key: "canManageBackupsAndSchedules", label: "Manage backups & schedules", help: "Create, restore and delete backups; scheduled tasks" },
    ],
  },
  {
    title: "Servers: players",
    keys: [
      { key: "canManagePlayers", label: "Manage players", help: "Kick, ban, pardon and whitelist" },
      { key: "canOpPlayers", label: "OP players", help: "Give or remove operator status" },
      { key: "canInspectPlayerInventory", label: "Edit player inventories", help: "Inventory and Ender Chest editor" },
    ],
  },
  {
    title: "Servers: templates",
    keys: [{ key: "canCloneTemplates", label: "Save servers as templates", help: "Creates hidden store presets" }],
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
  MAINTENANCE: {
    label: "Maintenance",
    description: "Inspects approved servers only: status, console (read-only), restart / stop. Tickets are read-only. No files or settings.",
    permissions: build(["canViewAllServers", "canViewConsole", "canPowerServers", "canViewTickets"], "MAINTENANCE"),
  },
  SUPPORT: {
    label: "Support",
    description: "Answers and opens tickets, manages world backup holds, views top-up receipts and basic server status. No console or files.",
    permissions: build(["canViewTickets", "canReplyTickets", "canCreateTickets", "canManageGraceHolds", "canViewTopUpReceipts", "canViewAllServers"], "SUPPORT"),
  },
  DEVELOPER: {
    label: "Developer",
    description: "Console, commands, files and plugins, server properties, backups and power on approved servers only. No tickets.",
    permissions: build(
      ["canViewAllServers", "canViewConsole", "canSendConsoleCommands", "canEditServerFiles", "canEditServerProperties", "canManageBackupsAndSchedules", "canPowerServers"],
      "DEVELOPER",
    ),
  },
  ADMIN: {
    label: "Admin (full staff access)",
    description: "Every staff permission switched on. The account role stays STAFF: wallet crediting, admin password resets, deleting or archiving servers, wipe / reinstall and port or subdomain edits remain impossible.",
    permissions: build(PERMISSION_KEYS, "ADMIN"),
  },
  TICKET_HELPER: {
    label: "Ticket helper",
    description: "Answers tickets and checks receipts. No customer emails, wallets or server controls.",
    permissions: build(["canViewTickets", "canReplyTickets", "canCreateTickets", "canManageGraceHolds", "canViewTopUpReceipts"], "TICKET_HELPER"),
  },
  SERVER_TECHNICIAN: {
    label: "Server technician",
    description: "Fixes assigned servers: power, console, settings, files, players, backups, templates, Crafty and ports. No emails or wallets.",
    permissions: build(
      [
        "canCreateTickets", "canViewAllServers", "canPowerServers", "canKillServer", "canViewConsole", "canSendConsoleCommands", "canEditServerProperties", "canEditServerFiles",
        "canManagePlayers", "canOpPlayers", "canInspectPlayerInventory", "canManageBackupsAndSchedules", "canCloneTemplates", "canViewCraftyMonitor", "canViewPortScanner",
      ],
      "SERVER_TECHNICIAN",
    ),
  },
  NETWORK_MODERATOR: {
    label: "Network moderator",
    description: "Runs the public network showcase and maintenance broadcasts, helps in tickets.",
    permissions: build(["canManageNetworkShowcase", "canBroadcastMaintenance", "canViewTickets", "canReplyTickets", "canCreateTickets", "canViewAllServers", "canViewConsole", "canManagePlayers"], "NETWORK_MODERATOR"),
  },
};

/**
 * Flags that were split out of a coarser one. A stored set that predates the split has no value for them, so
 * they inherit the parent flag — existing staff keep exactly the access they had.
 */
export const SPLIT_FLAG_PARENT: Partial<Record<PermissionKey, PermissionKey>> = {
  canKillServer: "canPowerServers",
  canViewConsole: "canSendConsoleCommands",
  canManagePlayers: "canSendConsoleCommands",
  canOpPlayers: "canSendConsoleCommands",
  canEditServerProperties: "canEditServerFiles",
  canManageBackupsAndSchedules: "canEditServerFiles",
};

/** Stored JSON → a complete permission set (unknown keys dropped, missing flags false, split flags inherit). */

export function normalizePermissions(raw: unknown): StaffPermissionSet {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const isObject = !!raw && typeof raw === "object" && !Array.isArray(raw);
  const preset = typeof src.presetName === "string" && (STAFF_PRESET_NAMES as readonly string[]).includes(src.presetName) ? (src.presetName as StaffPresetKey) : "CUSTOM";
  const set = { presetName: preset } as StaffPermissionSet;
  for (const k of PERMISSION_KEYS) {
    const parent = SPLIT_FLAG_PARENT[k];
    // Stored staff that predate canCreateTickets keep the ability (nobody loses access); garbage input stays all-false.
    const legacyDefault = k === "canCreateTickets" ? isObject : false;
    set[k] = typeof src[k] === "boolean" ? src[k] === true : parent ? src[parent] === true : legacyDefault;
  }
  // Running commands needs a console to read.
  if (set.canSendConsoleCommands) set.canViewConsole = true;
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
