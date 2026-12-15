"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { BOARD_COLUMNS, isDroppable, moveFor, type BoardColumn } from "@/lib/ticket-board";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

/** Drag-and-drop on the triage board. Needs canReplyTickets; TOP-UP and HOLD are category filter columns and reject drops. */
export async function moveTicketToColumn(ticketId: number, column: BoardColumn): Promise<ActionResult> {
  return safe(async () => {
    const { user: staff } = await requirePermission("canReplyTickets");
    if (!(BOARD_COLUMNS as readonly string[]).includes(column)) return fail("Unknown column");
    if (!isDroppable(column)) return fail("TOP-UP and HOLD are filter columns — tickets can't be dropped there");
    const move = moveFor(column);
    if (!move) return fail("This column doesn't accept drops");
    const ticket = await prisma.ticket.findUnique({ where: { id: ticketId }, select: { id: true, status: true, priority: true } });
    if (!ticket) return fail("Ticket not found");
    if (ticket.status === "CLOSED") return fail("Closed tickets can't be moved");
    await prisma.ticket.update({ where: { id: ticketId }, data: move });
    await audit(staff.id, "ticket.update", { type: "ticket", id: String(ticketId) }, { board: column, from: { status: ticket.status, priority: ticket.priority }, to: move });
    revalidatePath("/admin/tickets");
    return ok(undefined, `Ticket #${ticketId} moved to ${column.toLowerCase()}`);
  });
}
