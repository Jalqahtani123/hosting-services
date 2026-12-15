import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { loadDesk } from "@/components/tickets/load";
import { LifeBuoy } from "lucide-react";
import { EmptyState } from "@/components/ui/primitives";
import { TicketDesk } from "@/components/tickets/ticket-desk";

export const metadata: Metadata = { title: "Support" };

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ ticket?: string }> }) {
  const user = await requireUser();
  const { ticket } = await searchParams;
  const [s, desk, servers] = await Promise.all([
    getSettings(),
    loadDesk({ userId: user.id }, ticket ? Number(ticket) : null, (t) => t.userId === user.id),
    prisma.server.findMany({ where: { ownerId: user.id, status: { notIn: ["TERMINATED", "ARCHIVED"] } }, select: { id: true, name: true } }),
  ]);
  return (
    <div className="space-y-4">
      {desk.tickets.length === 0 && (
        <EmptyState testId="empty-support" icon={<LifeBuoy className="h-7 w-7" />} title="No tickets yet">
          Questions about billing, a top-up or your server? Open a ticket below and our team will reply here — you will also get a bell notification.
        </EmptyState>
      )}
      <TicketDesk mode="user" {...desk} currency={s.currency} basePath="/dashboard/support" servers={servers} />
    </div>
  );
}
