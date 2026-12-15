import type { Metadata } from "next";
import { requireStaff } from "@/lib/session";
import { getEffectivePermissions, maskEmailForStaff, maskIp } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { getCapacity } from "@/lib/capacity";
import { hostDisk } from "@/lib/disk-guard";
import { HardDrive } from "lucide-react";
import { runLifecycle } from "@/lib/lifecycle";
import { formatMoney } from "@/lib/money";
import { ADMIN_KPIS, orderedIds } from "@/lib/widgets";
import { CommandCenter, type Kpi } from "@/components/admin/command-center";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminHome() {
  const user = await requireStaff();
  const perms = getEffectivePermissions(user);
  const walletHidden = !perms.canViewWalletBalances;
  await runLifecycle().catch((err) => console.error("[admin] lifecycle", err));
  const since7 = new Date(Date.now() - 7 * 86_400_000);
  const since30 = new Date(Date.now() - 30 * 86_400_000);
  const [s, cap, nodes, credits, purchases, servers, running, openTickets, topups, signups, recentUsers, audit, waitlist, inGrace] = await Promise.all([
    getSettings(),
    getCapacity(),
    prisma.node.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.walletTransaction.aggregate({ _sum: { amount: true }, where: { amount: { gt: 0 }, type: { in: ["DEPOSIT", "ADMIN_ADJUSTMENT"] } } }),
    prisma.walletTransaction.aggregate({ _sum: { amount: true }, where: { type: { in: ["SERVER_PURCHASE", "RENEWAL"] }, createdAt: { gte: since30 } } }),
    prisma.server.count({ where: { status: { not: "TERMINATED" } } }),
    prisma.server.count({ where: { status: "RUNNING" } }),
    prisma.ticket.count({ where: { status: { in: ["OPEN", "PENDING"] } } }),
    prisma.ticket.count({ where: { category: "TOPUP", topUpCreditedAt: null, status: { in: ["OPEN", "PENDING"] } } }),
    prisma.user.count({ where: { createdAt: { gte: since7 } } }),
    prisma.user.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: { id: true, name: true, email: true, createdAt: true } }),
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 8, include: { actor: { select: { name: true, email: true } } } }),
    prisma.waitlistEntry.findMany({ orderBy: { createdAt: "asc" }, take: 100 }),
    prisma.server.count({ where: { billingState: "GRACE_PERIOD" } }),
  ]);
  const g = cap.global;
  const kpis: Record<string, Kpi> = {
    credits: { label: "Wallet credits issued", hidden: walletHidden, value: walletHidden ? "" : formatMoney(credits._sum.amount ?? 0, s.currency), sub: walletHidden ? "Hidden by Admin" : "all-time deposits & credits", tone: "brand" },
    servers: { label: "Active servers", value: String(servers), sub: `${running} running now`, tone: "accent" },
    ram: { label: "Allocated RAM", value: `${g.maxRamGb ? Math.round((g.usedRamGb / g.maxRamGb) * 100) : 0}%`, sub: `${g.usedRamGb} / ${g.maxRamGb} GB in pool`, tone: g.usedRamGb / (g.maxRamGb || 1) > 0.85 ? "warn" : "brand" },
    tickets: { label: "Open top-up / support tickets", value: String(openTickets), sub: `${topups} top-up request(s) waiting`, tone: topups ? "warn" : "accent", href: "/admin/tickets" },
    signups: { label: "Recent signups", value: String(signups), sub: "last 7 days", tone: "accent", href: "/admin/users" },
    revenue: { label: "Wallet spend (30 days)", hidden: walletHidden, value: walletHidden ? "" : formatMoney(-(purchases._sum.amount ?? 0), s.currency), sub: walletHidden ? "Hidden by Admin" : "purchases + renewals", tone: "brand" },
  };
  const disk = hostDisk();
  return (
    <>
    {cap.diskPaused && disk && (
      <div role="alert" data-testid="disk-guard-banner" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
        <HardDrive className="h-4 w-4" /> <b>Host Disk Guard: new orders are paused.</b> Only {disk.freeGb} GB free on <code>{disk.path}</code> (floor {s.diskGuardMinGb} GB). Delete old backups or archives, or lower the floor in Operations → Growth & alerts.
      </div>
    )}
    {!cap.diskPaused && disk && s.diskGuardMinGb > 0 && disk.freeGb < s.diskGuardMinGb * 2 && (
      <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
        <HardDrive className="h-4 w-4" /> Host disk is getting low: {disk.freeGb} GB free (orders pause below {s.diskGuardMinGb} GB).
      </div>
    )}
    <CommandCenter
      isAdmin={user.role === "ADMIN"}
      capacity={{ ...g }}
      spots={cap.spots}
      currency={s.currency}
      billing={{
        maxCustomerSpots: s.maxCustomerSpots,
        maxOrderAmount: s.maxOrderAmount,
        maxWalletCap: s.maxWalletCap,
        gracePeriodDays: s.gracePeriodDays,
        inGrace,
      }}
      waitlist={waitlist.map((w) => ({ id: w.id, email: maskEmailForStaff(w.email, perms), name: w.name, discord: w.discord, notifiedAt: w.notifiedAt?.toISOString() ?? null, createdAt: w.createdAt.toISOString() }))}
      nodes={nodes.map((n) => {
        const c = cap.nodes.find((x) => x.id === n.id)!;
        return {
          id: n.id, name: n.name, region: n.region, flag: n.flag, publicIp: maskIp(n.publicIp, perms) ?? "", internalHost: maskIp(n.internalHost, perms), provisioner: n.provisioner,
          externalRef: n.externalRef, maxSlots: n.maxSlots, maxRamGb: n.maxRamGb, portRangeFrom: n.portRangeFrom, portRangeTo: n.portRangeTo, status: n.status,
          usedSlots: c.usedSlots, usedRamGb: c.usedRamGb,
        };
      })}
      kpis={kpis}
      layout={orderedIds(user.adminLayout, ADMIN_KPIS)}
      recentUsers={recentUsers.map((u) => ({ ...u, email: maskEmailForStaff(u.email, perms), createdAt: u.createdAt.toISOString() }))}
      audit={audit.map((a) => ({ id: a.id, action: a.action, actor: a.actor ? a.actor.name ?? maskEmailForStaff(a.actor.email, perms) : "system", createdAt: a.createdAt.toISOString(), targetType: a.targetType }))}
    />
    </>
  );
}
