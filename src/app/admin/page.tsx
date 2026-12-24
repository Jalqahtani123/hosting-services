import type { Metadata } from "next";
import { requireStaff } from "@/lib/session";
import { getEffectivePermissions, maskEmailForStaff, maskIp } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { serverScope } from "@/lib/staff-scope";
import { getCapacity } from "@/lib/capacity";
import { hostDisk } from "@/lib/disk-guard";
import os from "node:os";
import { HardDrive, MemoryStick } from "lucide-react";
import { hostGauges } from "@/lib/host-stats";
import { runLifecycle } from "@/lib/lifecycle";
import { formatMoney } from "@/lib/money";
import { ADMIN_KPIS, orderedIds } from "@/lib/widgets";
import { DeployServerCard } from "@/components/admin/deploy-server-card";
import { TopupRequestsCard } from "@/components/admin/topup-requests-card";
import { ADMIN_DIRECT_REFERENCE } from "@/lib/wallet-transfer";
import { WalletCreditCard } from "@/components/admin/wallet-credit-card";
import { getPackages, getPlanConfig } from "@/lib/plan-config-server";
import { CommandCenter, type Kpi } from "@/components/admin/command-center";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminHome() {
  const user = await requireStaff();
  const perms = getEffectivePermissions(user);
  const walletHidden = !perms.canViewWalletBalances;
  await runLifecycle().catch((err) => console.error("[admin] lifecycle", err));
  const since7 = new Date(Date.now() - 7 * 86_400_000);
  const since30 = new Date(Date.now() - 30 * 86_400_000);
  const [s, cap, nodes, credits, revenueAgg, customerServers, running, openTickets, topups, signups, recentUsers, audit, waitlist, inGrace] = await Promise.all([
    getSettings(),
    getCapacity(),
    prisma.node.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.walletTransaction.aggregate({ _sum: { amount: true }, where: { amount: { gt: 0 }, type: { in: ["DEPOSIT", "ADMIN_ADJUSTMENT"] }, OR: [{ reference: null }, { reference: { not: ADMIN_DIRECT_REFERENCE } }] } }),
    prisma.walletTransaction.aggregate({ _sum: { amount: true }, where: { type: { in: ["SERVER_PURCHASE", "RENEWAL", "UPGRADE"] }, createdAt: { gte: since30 } } }),
    prisma.server.aggregate({ _count: true, _sum: { monthlyPrice: true }, where: { status: { notIn: ["TERMINATED", "ARCHIVED"] }, billingState: "ACTIVE", staffOnly: false, ...serverScope(user) } }),
    prisma.server.count({ where: { status: "RUNNING", ...serverScope(user) } }),
    prisma.ticket.count({ where: { status: { in: ["OPEN", "PENDING"] } } }),
    prisma.payment.count({ where: { status: "PAID", paidAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
    prisma.user.count({ where: { createdAt: { gte: since7 } } }),
    prisma.user.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: { id: true, name: true, email: true, createdAt: true } }),
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 8, include: { actor: { select: { name: true, email: true } } } }),
    prisma.waitlistEntry.findMany({ orderBy: { createdAt: "asc" }, take: 100 }),
    prisma.server.count({ where: { billingState: "GRACE_PERIOD", status: { not: "ARCHIVED" }, ...serverScope(user) } }),
  ]);
  const g = cap.global;
  const [deployCfg, deployPackages] = user.role === "ADMIN" ? await Promise.all([getPlanConfig(), getPackages({ includeHidden: true })]) : [null, []];
  // manual website-ticket / Discord-ticket top-ups waiting for the owner (only the ADMIN ever sees or approves these)
  const pendingTopups = user.role === "ADMIN"
    ? await prisma.walletTopupRequest.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 50, include: { user: { select: { name: true, email: true } } } })
    : [];
  const activeCount = customerServers._count;
  const hidden = { hidden: walletHidden, sub: "Hidden by Admin" };
  const kpis: Record<string, Kpi> = {
    mrr: { label: "Live monthly recurring revenue", hidden: walletHidden, value: walletHidden ? "" : formatMoney(customerServers._sum.monthlyPrice ?? 0, s.currency), sub: walletHidden ? hidden.sub : `from ${activeCount} active customer server(s)`, tone: "brand" },
    revenue: { label: "Revenue (last 30 days)", hidden: walletHidden, value: walletHidden ? "" : formatMoney(-(revenueAgg._sum.amount ?? 0), s.currency), sub: walletHidden ? hidden.sub : "purchases + renewals + upgrades", tone: "brand" },
    servers: { label: "Active Customer Servers", value: String(activeCount), sub: activeCount === 0 ? "0 Active Customer Servers, ready for your first player order" : `${running} running now`, tone: "accent", href: "/admin/servers" },
    topups: { label: "Online payments (30 days)", value: String(topups), sub: topups ? "Stripe / SkipCash payments credited automatically" : "No online payments yet", tone: "accent" },
    credits: { label: "Wallet credits issued", hidden: walletHidden, value: walletHidden ? "" : formatMoney(credits._sum.amount ?? 0, s.currency), sub: walletHidden ? hidden.sub : "all-time deposits & credits", tone: "brand" },

    tickets: { label: "Open tickets", value: String(openTickets), sub: openTickets ? "Waiting on a reply from support" : "Inbox is clear", tone: openTickets ? "warn" : "accent", href: "/admin/tickets" },
    signups: { label: "Recent signups", value: String(signups), sub: "last 7 days", tone: "accent", href: "/admin/users" },
  };
  const disk = hostDisk();
  const gauges = hostGauges({ totalMemBytes: os.totalmem(), freeMemBytes: os.freemem(), load1: os.loadavg()[0] ?? 0, cpuCount: os.cpus().length, disk });
  const freeRamGb = Math.round((os.freemem() / 1024 ** 3) * 10) / 10;
  return (
    <>
    {cap.ramPaused && (
      <div role="alert" data-testid="ram-guard-banner" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-status-offline/30 bg-status-offline/15 px-4 py-3 text-sm text-status-offline">
        <MemoryStick className="h-4 w-4" /> <b>Host RAM Guard: new orders are paused.</b> Only {freeRamGb} GB of host RAM is free (floor {s.ramGuardMinFreeGb} GB). Stop an idle server or lower the floor in Promos &amp; growth settings.
      </div>
    )}
    {cap.diskPaused && disk && (
      <div role="alert" data-testid="disk-guard-banner" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-status-offline/30 bg-status-offline/15 px-4 py-3 text-sm text-status-offline">
        <HardDrive className="h-4 w-4" /> <b>Host Disk Guard: new orders are paused.</b> Only {disk.freeGb} GB free on <code>{disk.path}</code> (floor {s.diskGuardMinGb} GB). Delete old backups or archives, or lower the floor in Promos & growth settings.
      </div>
    )}
    {!cap.diskPaused && disk && s.diskGuardMinGb > 0 && disk.freeGb < s.diskGuardMinGb * 2 && (
      <div className="mb-4 flex items-center gap-2 rounded-xl border border-status-pending/30 bg-status-pending/15 px-4 py-2 text-sm text-status-pending">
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
      host={gauges}
      layout={orderedIds(user.adminLayout, ADMIN_KPIS)}
      recentUsers={recentUsers.map((u) => ({ ...u, email: maskEmailForStaff(u.email, perms), createdAt: u.createdAt.toISOString() }))}
      audit={audit.map((a) => ({ id: a.id, action: a.action, actor: a.actor ? a.actor.name ?? maskEmailForStaff(a.actor.email, perms) : "system", createdAt: a.createdAt.toISOString(), targetType: a.targetType }))}
    />
    {user.role === "ADMIN" && (
      <TopupRequestsCard
        currency={s.currency}
        requests={pendingTopups.map((t) => ({ id: t.id, code: t.code, name: t.user.name, email: t.user.email, amount: t.amount, method: t.method, createdAt: t.createdAt.toISOString() }))}
      />
    )}
    {user.role === "ADMIN" && <div className="mt-4 border-t border-border-subtle pt-4"><WalletCreditCard currency={s.currency} /></div>}
    {deployCfg && <DeployServerCard packages={deployPackages} cfg={deployCfg} currency={s.currency} />}
    </>
  );
}
