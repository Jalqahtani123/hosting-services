import { NextResponse } from "next/server";
import { getSessionUser, isStaff } from "@/lib/session";
import { getEffectivePermissions } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { loadMessagesSince, ticketScope, type DeskViewer } from "@/components/tickets/load";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Light poll behind the live ticket thread: only the messages newer than `?after=<ISO>` plus the ticket status, so the
 * client never has to re-render the whole desk page. Same visibility rules as the desk: the ticket owner, or staff whose
 * permissions cover the ticket's category.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  const ticketId = Number((await params).id);
  if (!Number.isInteger(ticketId) || ticketId < 1) return NextResponse.json({ error: "Not found" }, { status: 404, headers: NO_STORE });
  const ticket = await prisma.ticket.findUnique({ where: { id: ticketId }, select: { userId: true, category: true, status: true } });
  if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404, headers: NO_STORE });

  let viewer: DeskViewer | undefined;
  if (ticket.userId !== user.id) {
    if (!isStaff(user)) return NextResponse.json({ error: "Not found" }, { status: 404, headers: NO_STORE });
    const perms = getEffectivePermissions(user);
    const isAdmin = user.role === "ADMIN";
    if (!isAdmin && !(perms.canViewTickets || perms.canViewTopUpReceipts || perms.canManageGraceHolds)) return NextResponse.json({ error: "Not found" }, { status: 404, headers: NO_STORE });
    const scope = ticketScope(perms, isAdmin);
    if (scope && !(scope.category as { in: string[] }).in.includes(ticket.category)) return NextResponse.json({ error: "Not found" }, { status: 404, headers: NO_STORE });
    viewer = { perms, isAdmin, scopeUser: user };
  }

  const after = new URL(req.url).searchParams.get("after");
  const messages = await loadMessagesSince(ticketId, after, viewer);
  return NextResponse.json({ messages, status: ticket.status }, { headers: NO_STORE });
}
