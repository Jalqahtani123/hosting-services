import "server-only";
import type { Server, User } from "@prisma/client";
import { prisma } from "./prisma";
import { isStaff } from "./session";
import { permissionsFor as getEffectivePermissions } from "./rbac-types";

export type ServerPerms = {
  owner: boolean;
  staff: boolean;
  /** Player inventory / Ender Chest editor */
  inventory: boolean;
  /** Raw node IP and SFTP host may be shown (masked for staff without canViewServerIpAndSftp) */
  seeNetwork: boolean;
  console: boolean;
  files: boolean;
  power: boolean;
  backups: boolean;
  settings: boolean;
  billing: boolean;
  subusers: boolean;
};

export type Permission = Exclude<keyof ServerPerms, "owner" | "staff" | "seeNetwork">;

export async function getServerAccess(serverId: string, user: User): Promise<{ server: Server; perms: ServerPerms } | null> {
  const server = await prisma.server.findUnique({ where: { id: serverId } });
  if (!server || server.status === "TERMINATED" || server.billingState === "DELETED") return null;
  if (server.ownerId === user.id || user.role === "ADMIN") {
    const owner = server.ownerId === user.id;
    return {
      server,
      perms: { owner, staff: user.role === "ADMIN", inventory: true, seeNetwork: true, console: true, files: true, power: true, backups: true, settings: true, billing: true, subusers: true },
    };
  }
  if (isStaff(user)) {
    // Staff see a customer's panel only with the permissions the Admin granted them.
    const p = getEffectivePermissions(user);
    if (!p.canViewAllServers && !p.canPowerServers && !p.canSendConsoleCommands && !p.canEditServerFiles && !p.canInspectPlayerInventory) return null;
    return {
      server,
      perms: {
        owner: false,
        staff: true,
        inventory: p.canInspectPlayerInventory,
        seeNetwork: p.canViewServerIpAndSftp,
        console: p.canSendConsoleCommands,
        files: p.canEditServerFiles,
        power: p.canPowerServers,
        backups: p.canEditServerFiles,
        settings: p.canEditServerFiles,
        billing: false,
        subusers: false,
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
      files: sub.canFiles,
      power: sub.canPower,
      backups: sub.canBackups,
      settings: sub.canSettings,
      billing: false,
      subusers: false,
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
