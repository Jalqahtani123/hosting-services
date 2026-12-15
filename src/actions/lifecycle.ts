"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, requireAdmin, requireStaff, requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { getServerAccess } from "@/lib/access";
import { assertServerInScope } from "@/lib/staff-scope";
import { archiveWorld, notifyWaitlist, openHoldTicket } from "@/lib/lifecycle";
import { notifyDiscord } from "@/lib/discord";
import { getCapacity } from "@/lib/capacity";
import { audit } from "@/lib/audit";
import { dateTime } from "@/lib/utils";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

/** "Message Owners to Hold My World Backup" — high-priority ticket for staff during the grace period. */
export async function requestWorldBackupHold(serverId: string): Promise<ActionResult<{ ticketId: number }>> {
  return safe(async () => {
    const user = await requireUser();
    const access = await getServerAccess(serverId, user);
    if (!access || !access.perms.owner) return fail("Only the server owner can request a world backup hold");
    const server = access.server;
    const existing = await openHoldTicket(serverId);
    if (existing) return ok({ ticketId: existing.id }, "Your hold request is already with our team");
    const ticket = await prisma.ticket.create({
      data: {
        userId: user.id,
        serverId,
        subject: `World backup hold: ${server.name}`,
        category: "WORLD_BACKUP",
        priority: "URGENT",
        messages: {
          create: {
            authorId: user.id,
            body: `Please keep a copy of my world for "${server.name}" in case it is deleted for non-payment.${
              server.graceEndsAt ? ` Scheduled deletion: ${dateTime(server.graceEndsAt)} (Qatar time).` : ""
            }`,
          },
        },
      },
    });
    void notifyDiscord("billing", `🗄️ World backup hold requested — ticket #${ticket.id}`, `**${user.name ?? user.email}** asked us to keep the world of **${server.name}**.`, [
      { name: "Deletion", value: server.graceEndsAt ? `${dateTime(server.graceEndsAt)} (Qatar)` : "not scheduled", inline: true },
    ]);
    await audit(user.id, "ticket.world_backup", { type: "server", id: serverId }, { ticketId: ticket.id });
    revalidatePath(`/dashboard/servers/${serverId}`);
    return ok({ ticketId: ticket.id }, "Request sent — our team will keep a copy of your world");
  });
}

/** Staff: archive a server's files now (from a World Backup Hold ticket). */
export async function archiveWorldForTicket(ticketId: number): Promise<ActionResult> {
  return safe(async () => {
    const { user: staff } = await requirePermission("canManageGraceHolds");
    const ticket = await prisma.ticket.findUnique({ where: { id: ticketId }, include: { server: true } });
    if (!ticket?.server) return fail("This ticket is not linked to a server");
    assertServerInScope(staff, ticket.server.id);
    if (ticket.server.status === "TERMINATED" || ticket.server.status === "ARCHIVED") return fail("The server was already deleted — check earlier messages for the automatic archive");
    const file = await archiveWorld(ticket.server);
    await prisma.ticketMessage.create({
      data: { ticketId, authorId: staff.id, isStaff: true, body: `🗄️ World archived (${file}). We'll keep it and send it to you — no further action needed.` },
    });
    await prisma.ticket.update({ where: { id: ticketId }, data: { status: "PENDING" } });
    await audit(staff.id, "world.archive", { type: "server", id: ticket.server.id }, { file, ticketId });
    revalidatePath("/admin/tickets");
    return ok(undefined, `Archived as ${file}`);
  });
}

/* ───────────── Waitlist ───────────── */

const waitlistSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  name: z.string().trim().max(60).optional(),
  discord: z.string().trim().max(40).optional(),
});

export async function joinWaitlist(input: z.input<typeof waitlistSchema>): Promise<ActionResult<{ position: number }>> {
  return safe(async () => {
    const parsed = waitlistSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const user = await getSessionUser();
    const entry = await prisma.waitlistEntry.upsert({
      where: { email: parsed.data.email },
      update: { name: parsed.data.name || undefined, discord: parsed.data.discord || undefined, notifiedAt: null },
      create: { email: parsed.data.email, name: parsed.data.name || null, discord: parsed.data.discord || null, userId: user?.id ?? null },
    });
    const position = await prisma.waitlistEntry.count({ where: { notifiedAt: null, createdAt: { lte: entry.createdAt } } });
    void notifyDiscord("order", "📝 New waitlist signup", `${parsed.data.email} joined the hosting waitlist (position #${position}).`);
    return ok({ position }, `You're #${position} on the waitlist — we'll email you the moment a spot opens.`);
  });
}

export async function removeWaitlistEntry(id: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    await prisma.waitlistEntry.delete({ where: { id } });
    await audit(admin.id, "waitlist.update", { type: "waitlist", id }, { removed: true });
    revalidatePath("/admin");
    return ok(undefined, "Removed from waitlist");
  });
}

export async function notifyWaitlistNow(): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const cap = await getCapacity();
    if (cap.outOfStock) return fail("No hosting spot is free yet — free a spot or raise the limit first");
    const n = await notifyWaitlist();
    await audit(admin.id, "waitlist.update", { type: "waitlist", id: "all" }, { notified: n });
    revalidatePath("/admin");
    return ok(undefined, n ? `Emailed ${n} waiting visitor(s)` : "Nobody new is waiting");
  });
}

/* ───────────── In-app notifications ───────────── */

export async function markNotificationsRead(ids?: string[]): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    await prisma.notification.updateMany({ where: { userId: user.id, readAt: null, ...(ids?.length ? { id: { in: ids } } : {}) }, data: { readAt: new Date() } });
    revalidatePath("/dashboard", "layout");
    return ok();
  });
}

/** Poll target for the notification bell (every 30 s): unread count + the newest unread notices. */
export async function notificationFeed(): Promise<{ count: number; items: { id: string; title: string; body: string; level: string; link: string | null; createdAt: string }[] }> {
  const user = await getSessionUser();
  if (!user) return { count: 0, items: [] };
  const [count, rows] = await Promise.all([
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    prisma.notification.findMany({ where: { userId: user.id, readAt: null }, orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  return { count, items: rows.map((n) => ({ id: n.id, title: n.title, body: n.body, level: n.level, link: n.link, createdAt: n.createdAt.toISOString() })) };
}
