import "server-only";
import { prisma } from "./prisma";

/** Per-server activity feed (owner + sub-users + staff actions), shown in the Activity tool. */
export async function logActivity(serverId: string, userId: string | null, action: string, detail?: string) {
  await prisma.serverActivity.create({ data: { serverId, userId, action, detail: detail?.slice(0, 300) ?? null } }).catch(() => undefined);
}
