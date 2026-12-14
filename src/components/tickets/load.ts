import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { DeskMessage, DeskTicket } from "./ticket-desk";

const include = {
  user: { select: { id: true, name: true, email: true, discordUsername: true, walletBalance: true } },
  server: { select: { name: true, status: true, graceEndsAt: true } },
  attachments: { select: { id: true, filename: true, mime: true, size: true }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.TicketInclude;

type Row = Prisma.TicketGetPayload<{ include: typeof include }>;

function toDesk(t: Row): DeskTicket {
  return {
    id: t.id,
    subject: t.subject,
    category: t.category,
    priority: t.priority,
    status: t.status,
    serverId: t.serverId,
    serverStatus: t.server?.status ?? null,
    graceEndsAt: t.server?.graceEndsAt?.toISOString() ?? null,
    attachments: t.attachments,
    topUpAmount: t.topUpAmount,
    topUpCreditedAt: t.topUpCreditedAt?.toISOString() ?? null,
    updatedAt: t.updatedAt.toISOString(),
    user: t.user,
    serverName: t.server?.name ?? null,
  };
}

export async function loadDesk(where: Prisma.TicketWhereInput, selectedId: number | null, guard: (t: Row) => boolean) {
  // URGENT world-backup holds float to the top, then newest activity.
  const rows = await prisma.ticket.findMany({ where, include, orderBy: [{ priority: "desc" }, { updatedAt: "desc" }], take: 200 });
  let selected: Row | null = null;
  if (selectedId) {
    const row = await prisma.ticket.findUnique({ where: { id: selectedId }, include });
    if (row && guard(row)) selected = row;
  }
  const messages: DeskMessage[] = selected
    ? (
        await prisma.ticketMessage.findMany({
          where: { ticketId: selected.id },
          orderBy: { createdAt: "asc" },
          include: { author: { select: { name: true, email: true } } },
        })
      ).map((m) => ({ id: m.id, body: m.body, isStaff: m.isStaff, createdAt: m.createdAt.toISOString(), author: m.isStaff ? `${m.author.name ?? "Staff"} (staff)` : m.author.name ?? m.author.email }))
    : [];
  return { tickets: rows.map(toDesk), selected: selected ? toDesk(selected) : null, messages };
}
