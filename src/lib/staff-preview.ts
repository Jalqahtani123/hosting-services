import { PERMISSION_GROUPS, PERMISSION_KEYS, maskEmailForStaff, maskHostIpForStaff, type PermissionKey, type StaffPermissionSet } from "./rbac-types";
import { canStaffAccessServer, type StaffServerAccess } from "./staff-server-access";

/**
 * Pure helpers behind the admin "Preview as Staff" modal and the permission-change audit entries.
 * Nothing here impersonates anyone: it only describes what a permission set + server scope would allow.
 */

export type PreviewServer = {
  id: string;
  name: string;
  software: string;
  /** Owner display name, or null when the owner has none */
  ownerName: string | null;
  ownerEmail: string;
  status?: string;
};

export type ServerGroup = "game" | "proxy";

/** Proxies (Velocity / BungeeCord) are network services; everything else is a game server. */
export function serverGroup(software: string): ServerGroup {
  return software === "VELOCITY" || software === "BUNGEECORD" ? "proxy" : "game";
}

/** Powers that are not permission flags and can never be granted to staff, whatever the preset. */
export const STAFF_NEVER_ALLOWED: readonly string[] = [
  "Credit or debit wallets (staff can only view receipts)",
  "Reset an Admin password or create another Admin",
  "Delete or archive servers",
  "Wipe or reinstall a server",
  "Edit ports or subdomains",
];

const TAB_RULES: { label: string; needs: PermissionKey; serverTab?: boolean }[] = [
  { label: "Tickets", needs: "canViewTickets" },
  { label: "Top-up receipts", needs: "canViewTopUpReceipts" },
  { label: "Servers board", needs: "canViewAllServers" },
  { label: "Console", needs: "canViewConsole", serverTab: true },
  { label: "Files & plugins", needs: "canEditServerFiles", serverTab: true },
  { label: "Settings", needs: "canEditServerProperties", serverTab: true },
  { label: "Backups & schedules", needs: "canManageBackupsAndSchedules", serverTab: true },
  { label: "Players", needs: "canManagePlayers", serverTab: true },
  { label: "Crafty monitor", needs: "canViewCraftyMonitor" },
  { label: "Network showcase", needs: "canManageNetworkShowcase" },
  { label: "Port map", needs: "canViewPortScanner" },
];

export type StaffAccessPreview = {
  /** Permission labels switched on, grouped as in the matrix */
  allowedTools: { group: string; labels: string[] }[];
  /** Permission labels switched off */
  deniedTools: string[];
  tabs: string[];
  /** Servers this staff member can open (empty when they lack the Servers board permission or have no scope) */
  servers: { id: string; name: string; software: string; group: ServerGroup; owner: string }[];
  /** True when the staff member can open the Servers board at all */
  canOpenServers: boolean;
  masked: { email: string; wallet: string; ip: string };
  neverAllowed: readonly string[];
  summary: string;
};

export function describeStaffAccess(perms: StaffPermissionSet, access: StaffServerAccess, servers: PreviewServer[]): StaffAccessPreview {
  const allowedTools = PERMISSION_GROUPS.map((g) => ({ group: g.title, labels: g.keys.filter((k) => perms[k.key]).map((k) => k.label) })).filter((g) => g.labels.length > 0);
  const deniedTools = PERMISSION_GROUPS.flatMap((g) => g.keys.filter((k) => !perms[k.key]).map((k) => k.label));
  const scope = { role: "STAFF", serverAccessMode: access.serverAccessMode, allowedServerIds: access.allowedServerIds };
  const inScope = servers.filter((s) => canStaffAccessServer(scope, s.id));
  const canOpenServers = perms.canViewAllServers && inScope.length > 0;
  const visible = perms.canViewAllServers ? inScope : [];
  const tabs = TAB_RULES.filter((t) => perms[t.needs] && (!t.serverTab || canOpenServers)).map((t) => t.label);
  const sampleEmail = "customer@example.com";
  return {
    allowedTools,
    deniedTools,
    tabs,
    servers: visible.map((s) => ({
      id: s.id,
      name: s.name,
      software: s.software,
      group: serverGroup(s.software),
      owner: s.ownerName ?? maskEmailForStaff(s.ownerEmail, perms),
    })),
    canOpenServers,
    masked: {
      email: maskEmailForStaff(sampleEmail, perms),
      wallet: perms.canViewWalletBalances ? "Visible (e.g. 120.00 QAR)" : "Hidden by Admin",
      ip: maskHostIpForStaff("203.0.113.7", 25565, perms),
    },
    neverAllowed: STAFF_NEVER_ALLOWED,
    summary: summarizeAccess(access, inScope.length, servers.length),
  };
}

function summarizeAccess(access: StaffServerAccess, allowed: number, total: number): string {
  if (access.serverAccessMode === "ALL") return `All ${total} server${total === 1 ? "" : "s"}`;
  if (access.serverAccessMode === "NONE") return `No servers`;
  return `${allowed} of ${total} server${total === 1 ? "" : "s"}`;
}

/** One-line live summary for the picker, e.g. "Developer on 3 of 12 servers". */
export function accessSummaryLine(presetLabel: string, access: StaffServerAccess, total: number): string {
  const n = access.allowedServerIds.length;
  if (access.serverAccessMode === "ALL") return `${presetLabel} on all ${total} server${total === 1 ? "" : "s"}`;
  if (access.serverAccessMode === "NONE" || n === 0) return `${presetLabel} on no servers`;
  return `${presetLabel} on ${n} of ${total} server${total === 1 ? "" : "s"}`;
}

/* ───────────── Audit diff ───────────── */

export type StaffAccessState = { perms: StaffPermissionSet; access: StaffServerAccess };

export type StaffAccessDiff = {
  preset?: { from: string; to: string };
  flags?: Partial<Record<PermissionKey, { from: boolean; to: boolean }>>;
  serverAccessMode?: { from: string; to: string };
  allowedServerIds?: { added: string[]; removed: string[]; addedTotal: number; removedTotal: number };
};

export const DIFF_ID_CAP = 20;

/** Only the keys that changed; server id lists are reduced to added / removed and capped. */
export function diffStaffAccess(before: StaffAccessState, after: StaffAccessState): StaffAccessDiff {
  const diff: StaffAccessDiff = {};
  if (before.perms.presetName !== after.perms.presetName) diff.preset = { from: before.perms.presetName, to: after.perms.presetName };
  for (const k of PERMISSION_KEYS) {
    if (before.perms[k] !== after.perms[k]) (diff.flags ??= {})[k] = { from: before.perms[k], to: after.perms[k] };
  }
  if (before.access.serverAccessMode !== after.access.serverAccessMode) diff.serverAccessMode = { from: before.access.serverAccessMode, to: after.access.serverAccessMode };
  const was = new Set(before.access.allowedServerIds);
  const now = new Set(after.access.allowedServerIds);
  const added = [...now].filter((id) => !was.has(id));
  const removed = [...was].filter((id) => !now.has(id));
  if (added.length || removed.length) {
    diff.allowedServerIds = { added: added.slice(0, DIFF_ID_CAP), removed: removed.slice(0, DIFF_ID_CAP), addedTotal: added.length, removedTotal: removed.length };
  }
  return diff;
}

export function isEmptyDiff(d: StaffAccessDiff): boolean {
  return Object.keys(d).length === 0;
}

/* ───────────── Server picker mapping (cards → mode + ids) ───────────── */

/** Ids a staff member can reach under `access`, given every server id. */
export function allowedIdSet(access: StaffServerAccess, allIds: readonly string[]): Set<string> {
  if (access.serverAccessMode === "ALL") return new Set(allIds);
  if (access.serverAccessMode === "NONE") return new Set();
  return new Set(access.allowedServerIds);
}

/** Cards map to SELECTED + ids; nothing allowed is NONE. (ALL only comes from the master toggle.) */
export function accessFromSet(ids: Iterable<string>): StaffServerAccess {
  const list = [...new Set(ids)];
  return list.length ? { serverAccessMode: "SELECTED", allowedServerIds: list } : { serverAccessMode: "NONE", allowedServerIds: [] };
}

export function toggleServerCard(access: StaffServerAccess, allIds: readonly string[], id: string, on: boolean): StaffServerAccess {
  const next = allowedIdSet(access, allIds);
  if (on) next.add(id);
  else next.delete(id);
  return accessFromSet(next);
}

/** "Allow all / Deny all (filtered)": only the ids in `filteredIds` change. */
export function setServerCards(access: StaffServerAccess, allIds: readonly string[], filteredIds: readonly string[], on: boolean): StaffServerAccess {
  const next = allowedIdSet(access, allIds);
  for (const id of filteredIds) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return accessFromSet(next);
}

/** Master "All servers" switch: on = ALL, off = NONE. */
export function setAllServers(on: boolean): StaffServerAccess {
  return on ? { serverAccessMode: "ALL", allowedServerIds: [] } : { serverAccessMode: "NONE", allowedServerIds: [] };
}
