"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser, requireAdmin, isStaff } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { notifyDiscord } from "@/lib/discord";
import { adjustWallet } from "@/lib/wallet";
import { audit } from "@/lib/audit";
import { formatMoney, toMinor } from "@/lib/money";
import { effectiveLimits } from "@/lib/limits";
import { validateTopUpAmount } from "@/lib/topup";
import { notifyUser } from "@/lib/notify";
import { fail, ok, okLink, safe, type ActionResult } from "@/lib/action";

const ticketSchema = z.object({
  subject: z.string().trim().min(3, "Subject is too short").max(120),
  category: z.enum(["SUPPORT", "TOPUP", "BILLING", "TECHNICAL", "WORLD_BACKUP"]),
  body: z.string().trim().min(3, "Message is too short").max(5000),
  serverId: z.string().optional().nullable(),
  topUpAmount: z.number().positive().max(1_000_000).optional().nullable(),
});

export async function createTicket(input: z.input<typeof ticketSchema>): Promise<ActionResult<{ id: number }>> {
  return safe(async () => {
    const user = await requireUser();
    const parsed = ticketSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const d = parsed.data;
    const settings = await prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } });
    const amountMinor = d.category === "TOPUP" && d.topUpAmount ? toMinor(d.topUpAmount) : null;
    if (d.category === "TOPUP") {
      const invalid = validateTopUpAmount(user, settings, amountMinor ?? 0);
      if (invalid) return fail(invalid);
    }
    const open = await prisma.ticket.count({ where: { userId: user.id, status: { in: ["OPEN", "PENDING"] } } });
    if (open >= 10) return fail("You have too many open tickets — please wait for staff to reply.");
    if (d.serverId) {
      const s = await prisma.server.findFirst({ where: { id: d.serverId, ownerId: user.id } });
      if (!s) return fail("Server not found");
    }
    const ticket = await prisma.ticket.create({
      data: {
        userId: user.id,
        subject: d.subject,
        category: d.category,
        serverId: d.serverId || null,
        topUpAmount: amountMinor,
        messages: { create: { authorId: user.id, body: d.body } },
      },
    });
    void notifyDiscord(
      d.category === "TOPUP" ? "topup" : "ticket",
      d.category === "TOPUP" ? `💰 Top-up request #${ticket.id}` : `🎫 New ticket #${ticket.id}`,
      `**${user.name ?? user.email}**: ${d.subject}\n\n${d.body.slice(0, 500)}`,
      [
        { name: "Category", value: d.category, inline: true },
        ...(amountMinor ? [{ name: "Amount", value: formatMoney(amountMinor, settings.currency), inline: true }] : []),
        { name: "User", value: `${user.email}${user.discordUsername ? ` (Discord: ${user.discordUsername})` : ""}` },
      ],
    );
    revalidatePath("/dashboard/support");
    return ok({ id: ticket.id }, `Ticket #${ticket.id} opened`);
  });
}

export async function replyTicket(ticketId: number, body: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const text = body.trim();
    if (text.length < 1 || text.length > 5000) return fail("Message must be 1–5000 characters");
    const ticket = await prisma.ticket.findUnique({ where: { id: ticketId } });
    const staff = isStaff(user);
    if (staff && ticket && ticket.userId !== user.id) await requirePermission("canReplyTickets");
    if (!ticket || (!staff && ticket.userId !== user.id)) return fail("Ticket not found");
    if (ticket.status === "CLOSED" && !staff) return fail("This ticket is closed — open a new one");
    await prisma.$transaction([
      prisma.ticketMessage.create({ data: { ticketId, authorId: user.id, body: text, isStaff: staff } }),
      prisma.ticket.update({ where: { id: ticketId }, data: { status: staff ? "PENDING" : "OPEN" } }),
    ]);
    if (staff && ticket.userId !== user.id) {
      void notifyUser(ticket.userId, { title: `Support replied to ticket #${ticketId}`, body: `${text.slice(0, 200)}${text.length > 200 ? "…" : ""}\n\nOpen the ticket to reply.`, level: "info", link: `/dashboard/support?ticket=${ticketId}` }).catch((e) => console.error("[tickets] notify failed", e));
    }
    if (!staff) void notifyDiscord("ticket", `💬 Reply on ticket #${ticketId}`, `**${user.name ?? user.email}**: ${text.slice(0, 500)}`);
    revalidatePath("/dashboard/support");
    revalidatePath("/admin/tickets");
    return ok();
  });
}

export async function closeOwnTicket(ticketId: number): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const res = await prisma.ticket.updateMany({ where: { id: ticketId, userId: user.id }, data: { status: "CLOSED" } });
    if (!res.count) return fail("Ticket not found");
    revalidatePath("/dashboard/support");
    return ok(undefined, "Ticket closed");
  });
}

export async function setTicketPriority(ticketId: number, priority: "NORMAL" | "HIGH" | "URGENT"): Promise<ActionResult> {
  return safe(async () => {
    const { user: staff } = await requirePermission("canReplyTickets");
    if (!["NORMAL", "HIGH", "URGENT"].includes(priority)) return fail("Invalid priority");
    await prisma.ticket.update({ where: { id: ticketId }, data: { priority } });
    await audit(staff.id, "ticket.update", { type: "ticket", id: String(ticketId) }, { priority });
    revalidatePath("/admin/tickets");
    return ok(undefined, `Priority set to ${priority.toLowerCase()}`);
  });
}

export async function setTicketStatus(ticketId: number, status: "OPEN" | "PENDING" | "RESOLVED" | "CLOSED"): Promise<ActionResult> {
  return safe(async () => {
    const { user: staff } = await requirePermission("canReplyTickets");
    await prisma.ticket.update({ where: { id: ticketId }, data: { status } });
    await audit(staff.id, "ticket.update", { type: "ticket", id: String(ticketId) }, { status });
    revalidatePath("/admin/tickets");
    return ok(undefined, `Ticket marked ${status.toLowerCase()}`);
  });
}

/** Approve a TOPUP ticket: credits the wallet once and records the ledger entry. */
export async function approveTopUp(ticketId: number, amountMajor: number, note: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const amount = toMinor(amountMajor);
    if (!(amount > 0)) return fail("Amount must be positive");
    const settings = await prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } });
    let creditedUserId: string | null = null;
    let receiptTxId: string | null = null;
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.ticket.updateMany({ where: { id: ticketId, topUpCreditedAt: null }, data: { topUpCreditedAt: new Date(), status: "CLOSED" } });
      if (!claimed.count) throw new Error("This top-up has already been credited");
      const ticket = await tx.ticket.findUniqueOrThrow({ where: { id: ticketId }, include: { user: true } });
      const { maxWalletCap } = effectiveLimits(ticket.user, settings);
      if (maxWalletCap !== null && ticket.user.walletBalance + amount > maxWalletCap) {
        throw new Error(`This would exceed the customer's wallet cap of ${formatMoney(maxWalletCap, settings.currency)} — raise their cap in Users & wallets first`);
      }
      const walletTx = await adjustWallet(tx, {
        userId: ticket.userId,
        amount,
        type: "DEPOSIT",
        note: note.trim() || `Top-up via ticket #${ticketId}`,
        actorId: admin.id,
        ticketId,
        reference: `ticket#${ticketId}`,
      });
      await tx.walletTransaction.update({ where: { id: walletTx.id }, data: { details: [{ label: `Wallet top-up — ${ticket.subject.replace(/^Top-up request: /, "")}`, amount }] } });
      creditedUserId = ticket.userId;
      receiptTxId = walletTx.id;
      await tx.ticketMessage.create({
        data: { ticketId, authorId: admin.id, isStaff: true, body: `✅ ${formatMoney(amount, settings.currency)} has been added to your wallet. Thank you!` },
      });
      await audit(admin.id, "wallet.topup_ticket_credit", { type: "user", id: ticket.userId }, { amount, ticketId, note }, tx);
    });
    if (creditedUserId) {
      await notifyUser(creditedUserId, {
        title: `✅ ${formatMoney(amount, settings.currency)} added to your wallet`,
        body: `Your top-up (ticket #${ticketId}) was confirmed by our team. Thank you!`,
        level: "success",
        link: "/dashboard/wallet",
      });
    }
    revalidatePath("/admin/tickets");
    const message = `Credited ${formatMoney(amount, settings.currency)} and closed the ticket`;
    return receiptTxId ? okLink(undefined, message, { href: `/dashboard/receipts/${receiptTxId}`, label: "View receipt" }) : ok(undefined, message);
  });
}
