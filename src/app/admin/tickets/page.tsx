import type { Metadata } from "next";
import type { Prisma } from "@prisma/client";
import { requireStaff } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { loadDesk } from "@/components/tickets/load";
import { TicketDesk } from "@/components/tickets/ticket-desk";

export const metadata: Metadata = { title: "Support desk" };

export default async function AdminTicketsPage({ searchParams }: { searchParams: Promise<{ ticket?: string; filter?: string }> }) {
  const user = await requireStaff();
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
  const [s, desk] = await Promise.all([getSettings(), loadDesk(where, ticket ? Number(ticket) : null, () => true)]);
  return <TicketDesk mode="staff" {...desk} currency={s.currency} isAdmin={user.role === "ADMIN"} basePath="/admin/tickets" filter={filter} />;
}
