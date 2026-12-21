import { customerTrialFields } from "@/lib/trial";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { DASHBOARD_WIDGETS, orderedIds } from "@/lib/widgets";
import { topUpConfig } from "@/lib/topup";
import { collapseReadyNotices, dedupeNotices } from "@/lib/alert-rules";
import { DashboardBoard } from "@/components/dashboard/dashboard-board";
import type { DashServer } from "@/components/dashboard/types";
import type { Server } from "@prisma/client";

function toDash(s: Server, ownerId: string): DashServer {
  return {
    id: s.id,
    name: s.name,
    status: s.status,
    software: s.software,
    version: s.version,
    ramGb: s.ramGb,
    cpuCores: s.vcpuCount ?? s.cpuCores,
    storageGb: s.storageGb,
    numericIp: s.numericIp,
    port: s.port,
    subdomain: s.subdomain,
    groupId: s.groupId,
    expiresAt: s.expiresAt?.toISOString() ?? null,
    isExternal: s.isExternal,
    billingState: s.billingState,
    graceEndsAt: s.graceEndsAt?.toISOString() ?? null,
    dnsStatus: s.dnsStatus,
    isOwner: s.ownerId === ownerId,
    ...customerTrialFields(s),
    renewMinor: s.monthlyPrice,
  };
}

export default async function DashboardPage() {
  const user = await requireUser();
  const [settings, servers, shared, groups, txs, tickets, notices] = await Promise.all([
    getSettings(),
    prisma.server.findMany({ where: { ownerId: user.id, status: { notIn: ["TERMINATED", "ARCHIVED"] } }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    prisma.server.findMany({
      where: { status: { notIn: ["TERMINATED", "ARCHIVED"] }, ownerId: { not: user.id }, subUsers: { some: { OR: [{ userId: user.id }, { email: user.email }] } } },
    }),
    prisma.serverGroup.findMany({ where: { userId: user.id }, orderBy: { sortOrder: "asc" } }),
    prisma.walletTransaction.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10 }),
    prisma.ticket.findMany({ where: { userId: user.id }, orderBy: { updatedAt: "desc" }, take: 5 }),
    prisma.notification.findMany({ where: { userId: user.id, readAt: null }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  return (
    <DashboardBoard
      notices={collapseReadyNotices(dedupeNotices(notices).map((n) => ({ id: n.id, title: n.title, body: n.body, level: n.level, link: n.link, createdAt: n.createdAt.toISOString() })))}
      servers={servers.map((s) => toDash(s, user.id))}
      shared={shared.map((s) => toDash(s, user.id))}
      groups={groups.map((g) => ({ id: g.id, name: g.name, color: g.color, collapsed: g.collapsed }))}
      layout={orderedIds(user.dashboardLayout, DASHBOARD_WIDGETS)}
      balance={user.walletBalance}
      transactions={txs.map((t) => ({ id: t.id, type: t.type, amount: t.amount, balanceAfter: t.balanceAfter, note: t.note, createdAt: t.createdAt.toISOString() }))}
      tickets={tickets.map((t) => ({ id: t.id, subject: t.subject, status: t.status, category: t.category, updatedAt: t.updatedAt.toISOString() }))}
      settings={{ currency: settings.currency, domainSuffix: settings.domainSuffix, topUp: topUpConfig(user, settings) }}
    />
  );
}
