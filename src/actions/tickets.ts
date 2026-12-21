"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser, isStaff } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { permissionsFor } from "@/lib/rbac-types";
import { notifyDiscord } from "@/lib/discord";
import { audit } from "@/lib/audit";
import { notifyUser } from "@/lib/notify";
import { fail, ok, safe, type ActionResult } from "@/lib/action";
import { toDeskMessage } from "@/components/tickets/load";
import type { ThreadMessage as DeskMessage } from "@/lib/ticket-thread";

const ticketSchema = z.object({
  subject: z.string().trim().min(3, "Subject is too short").max(120),
  category: z.enum(["SUPPORT", "BILLING", "TECHNICAL", "WORLD_BACKUP"]),
  body: z.string().trim().min(3, "Message is too short").max(5000),
  serverId: z.string().optional().nullable(),
});

export async function createTicket(input: z.input<typeof ticketSchema>): Promise<ActionResult<{ id: number }>> {
  return safe(async () => {
    const user = await requireUser();
    if (user.role === "STAFF" && !permissionsFor(user).canCreateTickets) return fail("Your Admin has not allowed you to create tickets");
    const parsed = ticketSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const d = parsed.data;
    const open = await prisma.ticket.count({ where: { userId: user.id, status: { in: ["OPEN", "PENDING"] } } });
    if (open >= 10) return fail("You have too many open tickets, please wait for staff to reply.");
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
        messages: { create: { authorId: user.id, body: d.body } },
      },
    });
    void notifyDiscord(
      "ticket",
      `🎫 New ticket #${ticket.id}`,
      `**${user.name ?? user.email}**: ${d.subject}\n\n${d.body.slice(0, 500)}`,
      [
        { name: "Category", value: d.category, inline: true },
        { name: "User", value: `${user.email}${user.discordUsername ? ` (Discord: ${user.discordUsername})` : ""}` },
      ],
    );
    revalidatePath("/dashboard/support");
    return ok({ id: ticket.id }, `Ticket #${ticket.id} opened`);
  });
}

/**
 * Saves a reply and returns it right away. Notifications (Discord, in-app) are fire-and-forget, and nothing here revalidates
 * pages: the desk shows the returned message instantly and syncs the rest in the background.
 */
export async function replyTicket(ticketId: number, body: string): Promise<ActionResult<DeskMessage>> {
  return safe(async () => {
    const user = await requireUser();
    const text = body.trim();
    if (text.length < 1 || text.length > 5000) return fail("Message must be 1–5000 characters");
    const ticket = await prisma.ticket.findUnique({ where: { id: ticketId } });
    const staff = isStaff(user);
    if (staff && ticket && ticket.userId !== user.id) await requirePermission("canReplyTickets");
    if (!ticket || (!staff && ticket.userId !== user.id)) return fail("Ticket not found");
    if (ticket.status === "CLOSED" && !staff) return fail("This ticket is closed, open a new one");
    const [saved] = await prisma.$transaction([
      prisma.ticketMessage.create({ data: { ticketId, authorId: user.id, body: text, isStaff: staff }, include: { author: { select: { name: true, email: true } } } }),
      prisma.ticket.update({ where: { id: ticketId }, data: { status: staff ? "PENDING" : "OPEN" } }),
    ]);
    if (staff && ticket.userId !== user.id) {
      void notifyUser(ticket.userId, { title: `Support replied to ticket #${ticketId}`, body: `${text.slice(0, 200)}${text.length > 200 ? "…" : ""}\n\nOpen the ticket to reply.`, level: "info", link: `/dashboard/support?ticket=${ticketId}` }).catch((e) => console.error("[tickets] notify failed", e));
    }
    if (!staff) void Promise.resolve(notifyDiscord("ticket", `💬 Reply on ticket #${ticketId}`, `**${user.name ?? user.email}**: ${text.slice(0, 500)}`)).catch((e) => console.error("[tickets] discord notify failed", e));
    return ok(toDeskMessage(saved));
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
