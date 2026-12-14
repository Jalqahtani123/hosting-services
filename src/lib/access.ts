import "server-only";
import type { Server, User } from "@prisma/client";
import { prisma } from "./prisma";
import { isStaff } from "./session";

export type ServerPerms = {
  owner: boolean;
  staff: boolean;
  console: boolean;
  files: boolean;
  power: boolean;
  backups: boolean;
  settings: boolean;
  billing: boolean;
  subusers: boolean;
};

export type Permission = Exclude<keyof ServerPerms, "owner" | "staff">;

export async function getServerAccess(serverId: string, user: User): Promise<{ server: Server; perms: ServerPerms } | null> {
  const server = await prisma.server.findUnique({ where: { id: serverId } });
  if (!server || server.status === "TERMINATED" || server.billingState === "DELETED") return null;
  if (server.ownerId === user.id || isStaff(user)) {
    const owner = server.ownerId === user.id;
    return {
      server,
      perms: { owner, staff: isStaff(user), console: true, files: true, power: true, backups: true, settings: true, billing: owner || user.role === "ADMIN", subusers: true },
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
