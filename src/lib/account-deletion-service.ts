import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { audit } from "./audit";
import { sendMail } from "./mail";
import { sendDiscordDm, discordDmConfigured } from "./discord-dm";
import { removeServerForDeletion } from "./server-removal";
import {
  DELETED_ACCOUNT_EMAIL,
  TOMBSTONE_LOCK,
  buildDeletionEmail,
  deletionNoticeText,
  summarizeChannels,
  type DeletionChannel,
} from "./account-deletion";
import type { DeletionFacts } from "./deletion-request";

/** Wallet balance, spend and server counts that decide whether an account needs the customer's consent. */
export async function loadDeletionFacts(userId: string): Promise<DeletionFacts> {
  const [user, spend, paidPayments, activeServers] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { walletBalance: true } }),
    prisma.walletTransaction.aggregate({ where: { userId, type: { in: ["SERVER_PURCHASE", "RENEWAL", "UPGRADE"] }, amount: { lt: 0 } }, _sum: { amount: true } }),
    prisma.payment.count({ where: { userId, status: "PAID" } }),
    prisma.server.count({ where: { ownerId: userId, status: { notIn: ["TERMINATED", "ARCHIVED"] } } }),
  ]);
  return { walletBalance: user?.walletBalance ?? 0, lifetimeSpend: Math.abs(spend._sum.amount ?? 0), paidPayments, activeServers };
}

export type DeletionVia = { kind: "admin" } | { kind: "customer_agreed"; requestId: string };

/**
 * The actual deletion: notify the user, remove their servers, revoke sessions, re-home the financial ledger on the tombstone
 * account, delete the row and write the audit entry. Shared by the admin's direct delete (empty accounts) and by the
 * customer's "Agree". Callers have already decided that deleting is allowed.
 */
export async function performAccountDeletion(
  actorId: string,
  userId: string,
  reason: string,
  via: DeletionVia,
  extra: Record<string, unknown> = {},
): Promise<{ remoteFailures: string[]; message: string }> {
  const target = await prisma.user.findUnique({ where: { id: userId }, include: { accounts: { select: { provider: true, providerAccountId: true } } } });
  if (!target) throw new Error("User not found");

  const snapshot = {
    email: target.email,
    name: target.name,
    role: target.role,
    discordId: target.accounts.find((a) => a.provider === "discord")?.providerAccountId ?? null,
  };

  // notify first, never blocks the deletion
  const channels: DeletionChannel[] = [];
  const notice = buildDeletionEmail(reason);
  try {
    const mail = await sendMail(snapshot.email, notice.subject, notice.text);
    channels.push({ channel: "email", attempted: true, delivered: mail.delivered, ...(mail.delivered ? {} : { note: "SMTP not configured (logged only)" }) });
  } catch (err) {
    console.error("[delete-user] email failed", err);
    channels.push({ channel: "email", attempted: true, delivered: false, note: err instanceof Error ? err.message.slice(0, 120) : "failed" });
  }
  if (snapshot.discordId && discordDmConfigured()) {
    const dm = await sendDiscordDm(snapshot.discordId, deletionNoticeText(reason));
    channels.push({ channel: "discord", attempted: dm.attempted, delivered: dm.delivered, ...(dm.error ? { note: dm.error } : {}) });
  } else {
    channels.push({ channel: "discord", attempted: false, delivered: false, note: snapshot.discordId ? "DISCORD_BOT_TOKEN not set" : "no linked Discord account" });
  }

  const owned = await prisma.server.findMany({ where: { ownerId: userId } });
  const reports = [];
  for (const server of owned) reports.push(await removeServerForDeletion(server));
  const remoteFailures = reports.flatMap((r) => r.errors.map((e) => `${r.name}: ${e}`));

  await prisma.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  await prisma.session.deleteMany({ where: { userId } });

  const kept = await prisma.$transaction(async (tx) => {
    const tomb = await tx.user.upsert({
      where: { email: DELETED_ACCOUNT_EMAIL },
      update: { ...TOMBSTONE_LOCK },
      create: { email: DELETED_ACCOUNT_EMAIL, ...TOMBSTONE_LOCK },
      select: { id: true },
    });
    await tx.session.deleteMany({ where: { userId: tomb.id } });
    await tx.account.deleteMany({ where: { userId: tomb.id } });
    const tx1 = await tx.walletTransaction.updateMany({ where: { userId }, data: { userId: tomb.id } });
    const pay = await tx.payment.updateMany({ where: { userId }, data: { userId: tomb.id } });
    await tx.user.delete({ where: { id: userId } });
    return { walletTransactions: tx1.count, payments: pay.count };
  });

  // audit after: the actor still exists, the target does not
  await audit(actorId, "ADMIN_DELETED_USER", { type: "user", id: userId }, {
    email: snapshot.email,
    name: snapshot.name,
    role: snapshot.role,
    reason,
    via: via.kind,
    ...(via.kind === "customer_agreed" ? { requestId: via.requestId } : {}),
    ...extra,
    serversDeleted: reports.filter((r) => r.deleted).map((r) => r.name),
    serversArchived: reports.filter((r) => r.archivedPath).map((r) => ({ name: r.name, archivedPath: r.archivedPath })),
    serverCount: owned.length,
    remoteFailures,
    channels: channels as unknown as Prisma.InputJsonValue,
    financialRecordsKept: kept,
  } as Prisma.InputJsonValue);

  const message = `Account deleted. ${summarizeChannels(channels)}.${remoteFailures.length ? ` ${remoteFailures.length} remote cleanup(s) failed: ${remoteFailures.join("; ").slice(0, 300)}` : ""}`;
  return { remoteFailures, message };
}
