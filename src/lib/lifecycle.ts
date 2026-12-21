import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Server } from "@prisma/client";
import { prisma } from "./prisma";
import { TRIAL_EXPIRED_REASON, TRIAL_RENEW_MESSAGE } from "./trial";
import { backupsRoot, hasLocalRoot, serverRoot } from "./paths";
import { suspendServer, terminateServer } from "./servers";
import { adjustWallet, InsufficientFundsError } from "./wallet";
import { audit } from "./audit";
import { notifyUser } from "./notify";
import { notifyDiscord } from "./discord";
import { getCapacity } from "./capacity";
import { sendMail } from "./mail";
import { linkBase } from "./request-origin";
import { formatMoney } from "./money";
import { formatCountdown, dateTime } from "./utils";
import { shutdownsPaused } from "./downtime-guard";

const run = promisify(execFile);
const DAY = 86_400_000;
export const BILLING_PERIOD_DAYS = 30;

async function settings() {
  return prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } });
}

function graceMessage(endsAt: Date, now = new Date()): string {
  return `Payment overdue: You have ${formatCountdown(endsAt.getTime() - now.getTime())} remaining to renew or download your files before your server is permanently deleted.`;
}

/* ───────────── ACTIVE → GRACE_PERIOD ───────────── */

async function enterGrace(server: Server, now = new Date()) {
  const s = await settings();
  const graceEndsAt = new Date(now.getTime() + s.gracePeriodDays * DAY);
  await suspendServer(server.id, `Payment overdue, renew before ${dateTime(graceEndsAt)} (Qatar time) or the server is permanently deleted`);
  await prisma.server.update({ where: { id: server.id }, data: { billingState: "GRACE_PERIOD", graceEndsAt, graceNotifiedAt: now } });
  const owner = await prisma.user.findUnique({ where: { id: server.ownerId } });
  const body = `${graceMessage(graceEndsAt, now)}\n\nServer: ${server.name}\nRenewal price: ${formatMoney(server.monthlyPrice, s.currency)}\nDeletion date: ${dateTime(graceEndsAt)} (Qatar time)\n\nYou can still download your world and backups from the server page during this time, or ask us to hold a copy of your world.`;
  await notifyUser(server.ownerId, { title: `⚠️ ${server.name}: payment overdue, ${s.gracePeriodDays} days until deletion`, body, level: "danger", link: `/dashboard/servers/${server.id}`, serverId: server.id });
  void notifyDiscord("billing", "⏳ Server entered grace period", `**${server.name}** (${owner?.email ?? server.ownerId}) was not renewed.`, [
    { name: "Deletes at", value: `${dateTime(graceEndsAt)} (Qatar)`, inline: true },
    { name: "Renewal", value: formatMoney(server.monthlyPrice, s.currency), inline: true },
  ]);
  await audit(null, "server.grace", { type: "server", id: server.id }, { graceEndsAt: graceEndsAt.toISOString(), days: s.gracePeriodDays });
}

export class TrialRenewError extends Error {}

/** Wallet renewal; also lifts a grace period. Throws InsufficientFundsError. */
export async function renewFromWallet(server: Server, actorId: string | null, now = new Date()) {
  if (server.isTrial) throw new TrialRenewError(TRIAL_RENEW_MESSAGE);
  await prisma.$transaction(async (tx) => {
    const walletTx = await adjustWallet(tx, { userId: server.ownerId, amount: -server.monthlyPrice, type: "RENEWAL", note: `${actorId ? "Renewal" : "Auto-renewal"}: ${server.name}`, serverId: server.id, actorId });
    await tx.walletTransaction.update({ where: { id: walletTx.id }, data: { details: [{ label: `Renewal, ${server.name} (${server.ramGb} GB, 30 days)`, amount: server.monthlyPrice }] } });
    const base = server.billingState === "ACTIVE" && server.expiresAt && server.expiresAt > now ? server.expiresAt : now;
    await tx.server.update({
      where: { id: server.id },
      data: {
        expiresAt: new Date(base.getTime() + BILLING_PERIOD_DAYS * DAY),
        ...(server.billingState === "GRACE_PERIOD"
          ? { billingState: "ACTIVE", graceEndsAt: null, graceNotifiedAt: null, status: "STOPPED", suspendedReason: null }
          : {}),
      },
    });
  });
  if (server.billingState === "GRACE_PERIOD") {
    await notifyUser(server.ownerId, { title: `✅ ${server.name} renewed`, body: "Thanks! Your server is active again, press Start to bring it back online.", level: "success", link: `/dashboard/servers/${server.id}`, serverId: server.id, email: false });
  }
}

/** Expired, still-active servers: auto-renew from the wallet or enter the grace period. */
async function processRenewals(now = new Date()) {
  const due = await prisma.server.findMany({
    where: { expiresAt: { lte: now }, billingState: "ACTIVE", isTrial: false, status: { notIn: ["TERMINATED", "ARCHIVED"] }, isExternal: false, monthlyPrice: { gt: 0 } },
  });
  let renewed = 0;
  let graced = 0;
  for (const server of due) {
    if (server.autoRenew) {
      try {
        await renewFromWallet(server, null, now);
        renewed++;
        continue;
      } catch (err) {
        if (!(err instanceof InsufficientFundsError)) throw err;
      }
    }
    // website was offline recently: no server is suspended until the grace window after recovery has passed
    if (shutdownsPaused(now.getTime())) continue;
    await enterGrace(server, now);
    graced++;
  }
  return { renewed, graced };
}

/* ───────────── World archives (backup holds) ───────────── */

export async function archiveWorld(server: Server): Promise<string> {
  if (!hasLocalRoot(server)) throw new Error("Automatic archives are only available for servers on local nodes, download the world from the panel instead.");
  const dir = path.join(backupsRoot(), "archives");
  await fs.mkdir(dir, { recursive: true });
  const name = `${server.id}-${new Date().toISOString().slice(0, 10)}-${Date.now().toString(36)}.tar.gz`;
  await fs.mkdir(serverRoot(server), { recursive: true });
  await run("tar", ["-czf", path.join(dir, name), "-C", serverRoot(server), "."], { timeout: 30 * 60_000 });
  return name;
}

export async function openHoldTicket(serverId: string) {
  return prisma.ticket.findFirst({ where: { serverId, category: "WORLD_BACKUP", status: { in: ["OPEN", "PENDING"] } }, orderBy: { createdAt: "desc" } });
}

/* ───────────── GRACE_PERIOD → DELETED ───────────── */

async function deleteForNonPayment(server: Server) {
  const hold = await openHoldTicket(server.id);
  let archive: string | null = null;
  if (hold) {
    try {
      archive = await archiveWorld(server);
    } catch (err) {
      console.error("[lifecycle] archive failed", err);
    }
  }
  if (!hold) {
    // nobody asked us to keep anything: remove backup archives too so the disk is freed
    const backups = await prisma.backup.findMany({ where: { serverId: server.id } });
    for (const b of backups) if (b.path) await fs.rm(b.path, { force: true }).catch(() => undefined);
    await prisma.backup.deleteMany({ where: { serverId: server.id } });
  }
  await terminateServer(server.id);
  await prisma.server.update({ where: { id: server.id }, data: { billingState: "DELETED", deletedAt: new Date(), graceEndsAt: null } });

  if (hold) {
    const staffBot = await prisma.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" } });
    if (staffBot) {
      await prisma.ticketMessage.create({
        data: {
          ticketId: hold.id,
          authorId: staffBot.id,
          isStaff: true,
          body: archive
            ? `🗄️ The grace period ended and the server was deleted. A full copy of the world was archived (${archive}). Staff will send it to you from this ticket.`
            : "🗄️ The grace period ended and the server was deleted. Staff will contact you about your world copy.",
        },
      });
      await prisma.ticket.update({ where: { id: hold.id }, data: { status: "OPEN", priority: "URGENT" } });
    }
  }
  await notifyUser(server.ownerId, {
    title: `🗑️ ${server.name} was deleted`,
    body: hold
      ? "Your server was deleted after the unpaid grace period. Because you asked us to hold your world, a copy was archived, we'll send it via your support ticket."
      : "Your server was deleted after the unpaid grace period ended. You can order a new server any time.",
    level: "danger",
    link: hold ? `/dashboard/support?ticket=${hold.id}` : "/dashboard",
    serverId: server.id,
  });
  void notifyDiscord("billing", "🗑️ Unpaid server deleted", `**${server.name}** was deleted after the grace period. Its hosting spot is free again.`, [
    { name: "World archive", value: archive ?? (hold ? "archive failed, check logs" : "not requested") },
  ]);
  await audit(null, "server.delete_unpaid", { type: "server", id: server.id }, { archive, holdTicket: hold?.id ?? null });
}

/** Grace reminders (24 h before) and deletions whose countdown has run out. */
async function processGraceExpiry(now = new Date()) {
  const inGrace = await prisma.server.findMany({ where: { isTrial: false, billingState: "GRACE_PERIOD", graceEndsAt: { not: null }, status: { notIn: ["TERMINATED", "ARCHIVED"] } } });
  let deleted = 0;
  let reminded = 0;
  for (const server of inGrace) {
    const ends = server.graceEndsAt!;
    if (ends <= now) {
      if (shutdownsPaused(now.getTime())) continue;
      await deleteForNonPayment(server);
      deleted++;
    } else if (ends.getTime() - now.getTime() < DAY && server.graceNotifiedAt && server.graceNotifiedAt.getTime() < ends.getTime() - DAY) {
      await notifyUser(server.ownerId, { title: `⏰ Last day: ${server.name} will be deleted soon`, body: graceMessage(ends, now), level: "danger", link: `/dashboard/servers/${server.id}`, serverId: server.id });
      await prisma.server.update({ where: { id: server.id }, data: { graceNotifiedAt: now } });
      reminded++;
    }
  }
  if (deleted > 0) await notifyWaitlist();
  return { deleted, reminded };
}

/* ───────────── Free trials ───────────── */

/** Suspends trials whose time ran out: container stopped, world files, subdomain and ports untouched. Never deletes, never bills. Idempotent. */
export async function expireTrials(now = new Date()): Promise<{ suspended: number }> {
  const due = await prisma.server.findMany({
    where: { isTrial: true, trialEndsAt: { not: null, lte: now }, status: { notIn: ["SUSPENDED", "TERMINATED", "ARCHIVED"] }, billingState: "ACTIVE" },
  });
  if (!due.length || shutdownsPaused(now.getTime())) return { suspended: 0 };
  let suspended = 0;
  for (const server of due) {
    if (!(await suspendServer(server.id, TRIAL_EXPIRED_REASON, { onlyExpiredTrial: now }))) continue;
    await notifyUser(server.ownerId, {
      title: `${server.name}: free trial ended`,
      body: "Your server is paused, nothing was deleted. Press Keep Server & Renew to bring it back online with the same address and world.",
      level: "warning",
      link: `/dashboard/servers/${server.id}`,
      serverId: server.id,
    }).catch(() => undefined);
    await audit(null, "server.trial_expire", { type: "server", id: server.id }, { trialEndsAt: server.trialEndsAt?.toISOString() ?? null });
    suspended++;
  }
  return { suspended };
}

export async function runLifecycle(now = new Date()) {
  const renewals = await processRenewals(now);
  const grace = await processGraceExpiry(now);
  const trials = await expireTrials(now);
  return { ...renewals, ...grace, trialsSuspended: trials.suspended };
}

/* ───────────── Waitlist ───────────── */

/** When spots are free, email everyone waiting (first come, first served) and ping Discord. */
export async function notifyWaitlist(): Promise<number> {
  const cap = await getCapacity();
  if (cap.outOfStock) return 0;
  const waiting = await prisma.waitlistEntry.findMany({ where: { notifiedAt: null }, orderBy: { createdAt: "asc" }, take: 200 });
  if (!waiting.length) return 0;
  const s = await settings();
  const base = await linkBase();
  for (const w of waiting) {
    await sendMail(
      w.email,
      `${s.brandName}: a hosting spot just opened`,
      `Hi ${w.name ?? ""},\n\nGood news, ${cap.spots.remaining} hosting spot(s) are available right now. Spots are first come, first served:\n${base}/order\n\nYou're receiving this because you joined the waitlist.`,
    ).catch(() => undefined);
  }
  await prisma.waitlistEntry.updateMany({ where: { id: { in: waiting.map((w) => w.id) } }, data: { notifiedAt: new Date() } });
  void notifyDiscord("order", "📣 Hosting spot available", `${cap.spots.remaining} spot(s) free, notified ${waiting.length} waitlisted visitor(s).`, [
    { name: "Waitlist", value: waiting.map((w) => w.email).slice(0, 10).join("\n") },
  ]);
  return waiting.length;
}
