import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { getLocale, t } from "@/lib/i18n";
import { loadDesk } from "@/components/tickets/load";
import { TicketDesk } from "@/components/tickets/ticket-desk";

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLocale(), "nav.support") };
}

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ ticket?: string }> }) {
  const user = await requireUser();
  const lang = await getLocale();
  const { ticket } = await searchParams;
  const [s, desk, servers] = await Promise.all([
    getSettings(),
    loadDesk({ userId: user.id }, ticket ? Number(ticket) : null, (t) => t.userId === user.id),
    prisma.server.findMany({ where: { ownerId: user.id, status: { notIn: ["TERMINATED", "ARCHIVED"] } }, select: { id: true, name: true } }),
  ]);
  return (
    <div className="space-y-4">
      <h1 className="display text-2xl">{t(lang, "nav.support")}</h1>
      <TicketDesk mode="user" {...desk} currency={s.currency} basePath="/dashboard/support" servers={servers} />
    </div>
  );
}
