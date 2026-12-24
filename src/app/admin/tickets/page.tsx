import type { Metadata } from "next";
import type { Prisma } from "@prisma/client";
import { pageGate } from "@/lib/page-gate";
import { getSettings } from "@/lib/settings";
import { loadDesk, ticketScope } from "@/components/tickets/load";
import Link from "next/link";
import { TicketDesk } from "@/components/tickets/ticket-desk";
import { TicketBoard } from "@/components/tickets/ticket-board";

export const metadata: Metadata = { title: "Support desk" };

export default async function AdminTicketsPage({ searchParams }: { searchParams: Promise<{ ticket?: string; filter?: string; view?: string; archived?: string }> }) {
  const { user, perms } = await pageGate("canViewTickets", "canViewTopUpReceipts", "canManageGraceHolds");
  const isAdmin = user.role === "ADMIN";
  const scope = ticketScope(perms, isAdmin);
  const { ticket, filter: rawFilter = "OPEN", view, archived } = await searchParams;
  // Closed (archived) tickets stay out of the queue unless the toggle is on or the CLOSED filter is picked on purpose.
  const showClosed = archived === "1" || rawFilter === "CLOSED";
  const filter = rawFilter;
  const board = view === "board" && !ticket;
  const where: Prisma.TicketWhereInput =
    board
      ? { status: { not: "CLOSED" } }
      : filter === "ALL"
      ? (showClosed ? {} : { status: { not: "CLOSED" } })
      : filter === "HOLDS"
          ? { category: "WORLD_BACKUP", status: { in: ["OPEN", "PENDING"] } }
          : filter === "URGENT"
            ? { priority: { in: ["URGENT", "HIGH"] }, status: { in: ["OPEN", "PENDING"] } }
            : ["OPEN", "PENDING", "RESOLVED", "CLOSED"].includes(filter)
              ? { status: filter as "OPEN" }
              : {};
  const scoped: Prisma.TicketWhereInput = scope ? { AND: [where, scope] } : where;
  const allowed = (t: { category: string }) => !scope || ((scope.category as { in: string[] }).in).includes(t.category);
  const [s, desk] = await Promise.all([getSettings(), loadDesk(scoped, ticket ? Number(ticket) : null, allowed, { perms, isAdmin, scopeUser: user })]);
  if (board) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="display text-2xl">Support desk</h1>
            <p className="text-sm text-text-secondary">Triage board, drag tickets between columns.</p>
          </div>
          <div className="flex rounded-lg border border-border-subtle text-sm" role="group" aria-label="View">
            <Link href="/admin/tickets" className="rounded-l-lg px-3 py-1.5 text-text-secondary hover:bg-bg-elevated" data-testid="view-list">List</Link>
            <span className="rounded-r-lg bg-bg-elevated px-3 py-1.5 text-text-primary" data-testid="view-board" aria-current="true">Board</span>
          </div>
        </div>
        <TicketBoard tickets={desk.tickets} currency={s.currency} canReply={perms.canReplyTickets} basePath="/admin/tickets" />
      </div>
    );
  }
  return (
    <>
      <h1 className="sr-only">Support desk</h1>
      <TicketDesk mode="staff" {...desk} currency={s.currency} isAdmin={isAdmin} canReply={perms.canReplyTickets} canArchive={perms.canManageGraceHolds} basePath="/admin/tickets" filter={filter} showClosed={showClosed} />
    </>
  );
}
