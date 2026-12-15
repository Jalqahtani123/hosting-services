import "server-only";
import { prisma } from "./prisma";

/** Discord "Client" role sync — granted while the user owns at least one ACTIVE server. Off unless all three env vars are set. */
export function discordRoleSyncEnabled() {
  return !!(process.env.DISCORD_BOT_TOKEN && process.env.DISCORD_GUILD_ID && process.env.DISCORD_CLIENT_ROLE_ID);
}

async function discordApi(method: "PUT" | "DELETE", path: string) {
  const res = await fetch(`https://discord.com/api/v10${path}`, {
    method,
    headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`, "X-Audit-Log-Reason": "Hosting client role sync" },
    signal: AbortSignal.timeout(8000),
  });
  return res.status;
}

/** Returns "granted" | "revoked" | "unchanged" | "skipped". Never throws. */
export async function syncDiscordRole(userId: string): Promise<string> {
  if (!discordRoleSyncEnabled()) return "skipped";
  try {
    const [account, user, active] = await Promise.all([
      prisma.account.findFirst({ where: { userId, provider: "discord" }, select: { providerAccountId: true } }),
      prisma.user.findUnique({ where: { id: userId }, select: { discordRoleGranted: true } }),
      prisma.server.count({ where: { ownerId: userId, billingState: "ACTIVE", status: { notIn: ["TERMINATED", "SUSPENDED", "ARCHIVED"] } } }),
    ]);
    if (!account || !user) return "skipped";
    const want = active > 0;
    if (want === user.discordRoleGranted) return "unchanged";
    const path = `/guilds/${process.env.DISCORD_GUILD_ID}/members/${account.providerAccountId}/roles/${process.env.DISCORD_CLIENT_ROLE_ID}`;
    const status = await discordApi(want ? "PUT" : "DELETE", path);
    // 204 = done; 404 on removal = they left the guild (nothing to remove)
    if (status === 204 || (!want && status === 404)) {
      await prisma.user.update({ where: { id: userId }, data: { discordRoleGranted: want } });
      return want ? "granted" : "revoked";
    }
    return "skipped";
  } catch {
    return "skipped";
  }
}

let lastSweep = 0;
/** Scheduler hook: reconcile every Discord-linked user at most every 10 minutes. */
export async function sweepDiscordRoles(now = Date.now()) {
  if (!discordRoleSyncEnabled() || now - lastSweep < 10 * 60_000) return;
  lastSweep = now;
  const accounts = await prisma.account.findMany({ where: { provider: "discord" }, select: { userId: true }, take: 2000 });
  for (const a of accounts) await syncDiscordRole(a.userId);
}
