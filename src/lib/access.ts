import "server-only";
import type { Server, User } from "@prisma/client";
import { prisma } from "./prisma";
import { isStaff } from "./session";
import { permissionsFor as getEffectivePermissions } from "./rbac-types";
import { canStaffAccessServer } from "./staff-server-access";

export type ServerPerms = {
  owner: boolean;
  staff: boolean;
  /** Player inventory / Ender Chest editor */
  inventory: boolean;
  /** Raw node IP and SFTP host may be shown (masked for staff without canViewServerIpAndSftp) */
  seeNetwork: boolean;
  console: boolean;
  files: boolean;
  /** Start / stop / restart */
  power: boolean;
  /** Force-kill the process */
  kill: boolean;
  /** Read the live console (console = run commands) */
  consoleView: boolean;
  /** Kick / ban / whitelist */
  players: boolean;
  /** Grant / remove OP */
  op: boolean;
  /** server.properties, MOTD, startup, Java, world */
  properties: boolean;
  /** Scheduled tasks */
  schedules: boolean;
  backups: boolean;
  settings: boolean;
  billing: boolean;
  subusers: boolean;
  /**
   * May run the irreversible tools (wipe all files, reinstall, world reset / replace) on top of the matching files /
   * properties permission. Always false for staff: those stay with the owner (and their sub-users) and the Admin.
   */
  destructive: boolean;
};

export type Permission = Exclude<keyof ServerPerms, "owner" | "staff" | "seeNetwork" | "destructive">;

/** Refusal text for staff reaching for an owner/Admin-only destructive tool. */
export const DESTRUCTIVE_STAFF_MESSAGE = "Only the owner or the Admin can wipe, reinstall or replace this server's world";

/** The permission a power action needs: kill is split from start/stop/restart. */
export function powerPermission(action: string): Permission {
  return action === "kill" ? "kill" : "power";
}

export async function getServerAccess(serverId: string, user: User): Promise<{ server: Server; perms: ServerPerms } | null> {
  const server = await prisma.server.findUnique({ where: { id: serverId } });
  if (!server || server.status === "TERMINATED" || server.status === "ARCHIVED" || server.billingState === "DELETED") return null;
  if (server.ownerId === user.id || user.role === "ADMIN") {
    const owner = server.ownerId === user.id;
    return {
      server,
      perms: { owner, staff: user.role === "ADMIN", inventory: true, seeNetwork: true, console: true, consoleView: true, files: true, power: true, kill: true, players: true, op: true, properties: true, schedules: true, backups: true, settings: true, billing: true, subusers: true, destructive: true },
    };
  }
  if (isStaff(user)) {
    // An unassigned server does not exist as far as staff are concerned ("not found", never "forbidden").
    if (!canStaffAccessServer(user, serverId)) return null;
    // Staff see a customer's panel only with the permissions the Admin granted them.
    const p = getEffectivePermissions(user);
    const serverFlags = [
      p.canViewAllServers, p.canPowerServers, p.canKillServer, p.canViewConsole, p.canSendConsoleCommands, p.canEditServerProperties,
      p.canEditServerFiles, p.canManagePlayers, p.canOpPlayers, p.canInspectPlayerInventory, p.canManageBackupsAndSchedules,
    ];
    if (!serverFlags.some(Boolean)) return null;
    return {
      server,
      perms: {
        owner: false,
        staff: true,
        inventory: p.canInspectPlayerInventory,
        seeNetwork: p.canViewServerIpAndSftp,
        console: p.canSendConsoleCommands,
        consoleView: p.canViewConsole || p.canSendConsoleCommands,
        files: p.canEditServerFiles,
        power: p.canPowerServers,
        kill: p.canKillServer,
        players: p.canManagePlayers,
        op: p.canOpPlayers,
        properties: p.canEditServerProperties,
        schedules: p.canManageBackupsAndSchedules,
        backups: p.canManageBackupsAndSchedules,
        settings: p.canEditServerProperties,
        billing: false,
        subusers: false,
        destructive: false,
      },
    };
  }
  const sub = await prisma.subUser.findFirst({
    where: { serverId, OR: [{ userId: user.id }, { email: user.email.toLowerCase() }] },
  });
  if (!sub) return null;
  return {
    server,
    perms: {
      owner: false,
      staff: false,
      inventory: sub.canFiles && sub.canConsole,
      seeNetwork: true,
      console: sub.canConsole,
      consoleView: sub.canConsole,
      files: sub.canFiles,
      power: sub.canPower,
      kill: sub.canPower,
      players: sub.canConsole,
      op: sub.canConsole,
      properties: sub.canSettings,
      schedules: sub.canSettings,
      backups: sub.canBackups,
      settings: sub.canSettings,
      billing: false,
      subusers: false,
      destructive: true,
    },
  };
}

/**
 * Throws unless the user holds the permission. Suspended servers only allow staff — except during the
 * unpaid grace period, when owners keep file and backup access so they can download their world.
 */
export async function assertServerPerm(serverId: string, user: User, perm: Permission) {
  const access = await getServerAccess(serverId, user);
  if (!access) throw new Error("Server not found");
  if (!access.perms[perm]) throw new Error("You do not have permission for this action");
  const graceAllowed = access.server.billingState === "GRACE_PERIOD" && (perm === "files" || perm === "backups");
  if (access.server.status === "SUSPENDED" && !access.perms.staff && perm !== "billing" && !graceAllowed) {
    throw new Error(`This server is suspended${access.server.suspendedReason ? `: ${access.server.suspendedReason}` : ""}`);
  }
  return access;
}
