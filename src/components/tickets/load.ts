import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { maskEmailForStaff, maskWalletForStaff, type StaffPermissionSet } from "@/lib/rbac-types";
import { canStaffAccessServer, type ServerScopeUser } from "@/lib/staff-server-access";
import type { DeskMessage, DeskTicket } from "./ticket-desk";

const include = {
  user: { select: { id: true, name: true, email: true, discordUsername: true, walletBalance: true } },
  server: { select: { name: true, status: true, graceEndsAt: true } },
  attachments: { select: { id: true, filename: true, mime: true, size: true }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.TicketInclude;

type Row = Prisma.TicketGetPayload<{ include: typeof include }>;

/** When set, the viewer is staff: customer email / wallet are masked and receipts need canViewTopUpReceipts. */
export type DeskViewer = { perms: StaffPermissionSet; isAdmin: boolean; /** staff server scope: server references outside it are blanked */ scopeUser?: ServerScopeUser };

function toDesk(t: Row, viewer?: DeskViewer): DeskTicket {
  const mask = viewer && !viewer.isAdmin ? viewer.perms : null;
  // A ticket may point at a server the staff member is not assigned to: hide the reference entirely.
  const serverVisible = !t.serverId || !viewer?.scopeUser || canStaffAccessServer(viewer.scopeUser, t.serverId);
  const server = serverVisible ? t.server : null;
  return {
    id: t.id,
    subject: t.subject,
    category: t.category,
    priority: t.priority,
    status: t.status,
    serverId: serverVisible ? t.serverId : null,
    serverStatus: server?.status ?? null,
    graceEndsAt: server?.graceEndsAt?.toISOString() ?? null,
    attachments: !viewer || viewer.isAdmin || viewer.perms.canViewTopUpReceipts || viewer.perms.canViewTickets ? t.attachments : [],
    updatedAt: t.updatedAt.toISOString(),
    user: mask ? { ...t.user, email: maskEmailForStaff(t.user.email, mask), walletBalance: maskWalletForStaff(t.user.walletBalance, mask) } : t.user,
    serverName: server?.name ?? null,
  };
}

type MessageRow = { id: string; body: string; isStaff: boolean; createdAt: Date; author: { name: string | null; email: string } };

/** One thread message as the desk shows it (staff authors are labelled; customer emails are masked for staff without the permission). */
export function toDeskMessage(m: MessageRow, viewer?: DeskViewer): DeskMessage {
  return {
    id: m.id,
    body: m.body,
    isStaff: m.isStaff,
    createdAt: m.createdAt.toISOString(),
    author: m.isStaff ? `${m.author.name ?? "Staff"} (staff)` : m.author.name ?? (viewer && !viewer.isAdmin ? maskEmailForStaff(m.author.email, viewer.perms) : m.author.email),
  };
}

/** Messages created at or after `afterIso` (inclusive, the client de-duplicates by id): the light query behind live thread updates. */
export async function loadMessagesSince(ticketId: number, afterIso: string | null, viewer?: DeskViewer): Promise<DeskMessage[]> {
  const after = afterIso ? new Date(afterIso) : null;
  const rows = await prisma.ticketMessage.findMany({
    where: { ticketId, ...(after && !Number.isNaN(after.getTime()) ? { createdAt: { gte: after } } : {}) },
    orderBy: { createdAt: "asc" },
    take: 200,
    include: { author: { select: { name: true, email: true } } },
  });
  return rows.map((m) => toDeskMessage(m, viewer));
}

export async function loadDesk(where: Prisma.TicketWhereInput, selectedId: number | null, guard: (t: Row) => boolean, viewer?: DeskViewer) {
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
      ).map((m) => toDeskMessage(m, viewer))
    : [];
  return { tickets: rows.map((r) => toDesk(r, viewer)), selected: selected ? toDesk(selected, viewer) : null, messages };
}

/** Which ticket categories a staff member may open, from their permissions (null = all). */
export function ticketScope(perms: StaffPermissionSet, isAdmin: boolean): Prisma.TicketWhereInput | null {
  if (isAdmin || perms.canViewTickets) return null;
  const cats: ("TOPUP" | "WORLD_BACKUP")[] = [];
  if (perms.canViewTopUpReceipts) cats.push("TOPUP");
  if (perms.canManageGraceHolds) cats.push("WORLD_BACKUP");
  return { category: { in: cats } };
}
