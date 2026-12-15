import type { Metadata } from "next";
import type { Prisma } from "@prisma/client";
import { pageGate } from "@/lib/page-gate";
import { getSettings } from "@/lib/settings";
import { loadDesk, ticketScope } from "@/components/tickets/load";
import { TicketDesk } from "@/components/tickets/ticket-desk";

export const metadata: Metadata = { title: "Support desk" };

export default async function AdminTicketsPage({ searchParams }: { searchParams: Promise<{ ticket?: string; filter?: string }> }) {
  const { user, perms } = await pageGate("canViewTickets", "canViewTopUpReceipts", "canManageGraceHolds");
  const isAdmin = user.role === "ADMIN";
  const scope = ticketScope(perms, isAdmin);
  const { ticket, filter = "OPEN" } = await searchParams;
  const where: Prisma.TicketWhereInput =
    filter === "ALL"
      ? {}
      : filter === "TOPUP"
        ? { category: "TOPUP", topUpCreditedAt: null }
        : filter === "HOLDS"
          ? { category: "WORLD_BACKUP", status: { in: ["OPEN", "PENDING"] } }
          : filter === "URGENT"
            ? { priority: { in: ["URGENT", "HIGH"] }, status: { in: ["OPEN", "PENDING"] } }
            : ["OPEN", "PENDING", "RESOLVED", "CLOSED"].includes(filter)
              ? { status: filter as "OPEN" }
              : {};
  const scoped: Prisma.TicketWhereInput = scope ? { AND: [where, scope] } : where;
  const allowed = (t: { category: string }) => !scope || ((scope.category as { in: string[] }).in).includes(t.category);
  const [s, desk] = await Promise.all([getSettings(), loadDesk(scoped, ticket ? Number(ticket) : null, allowed, { perms, isAdmin })]);
  return <TicketDesk mode="staff" {...desk} currency={s.currency} isAdmin={isAdmin} canReply={perms.canReplyTickets} canArchive={perms.canManageGraceHolds} basePath="/admin/tickets" filter={filter} />;
}
