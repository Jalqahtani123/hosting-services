import type { Metadata } from "next";
import { serverScope } from "@/lib/staff-scope";
import type { Prisma } from "@prisma/client";
import { pageGate } from "@/lib/page-gate";
import { rootAdminId } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { buildUserRow } from "@/lib/user-dto";
import { UserManager } from "@/components/admin/user-manager";

export const metadata: Metadata = { title: "Users & wallets" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string; role?: string; status?: string; provider?: string }> }) {
  const { user: viewer, perms } = await pageGate("canViewCustomerEmail", "canViewWalletBalances");
  const isAdmin = viewer.role === "ADMIN";
  const sp = await searchParams;
  // Staff who cannot see emails must not be able to probe them through the search box either.
  const searchEmail = isAdmin || perms.canViewCustomerEmail;
  const where: Prisma.UserWhereInput = {
    ...(sp.q
      ? { OR: [...(searchEmail ? [{ email: { contains: sp.q, mode: "insensitive" as const } }] : []), { name: { contains: sp.q, mode: "insensitive" } }, { discordUsername: { contains: sp.q, mode: "insensitive" } }] }
      : {}),
    ...(sp.role && ["USER", "STAFF", "ADMIN"].includes(sp.role) ? { role: sp.role as "USER" } : {}),
    ...(sp.status && ["ACTIVE", "SUSPENDED"].includes(sp.status) ? { status: sp.status as "ACTIVE" } : {}),
    ...(sp.provider === "email" ? { passwordHash: { not: null } } : sp.provider ? { accounts: { some: { provider: sp.provider } } } : {}),
  };
  const [s, users, total, rootId] = await Promise.all([
    getSettings(),
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 300,
      include: { accounts: { select: { provider: true } }, _count: { select: { servers: { where: { status: { notIn: ["TERMINATED", "ARCHIVED"] }, ...serverScope(viewer) } } } } },
    }),
    prisma.user.count({ where }),
    rootAdminId(),
  ]);
  const spend = perms.canViewWalletBalances
    ? await prisma.walletTransaction.groupBy({
        by: ["userId"],
        where: { userId: { in: users.map((u) => u.id) }, type: { in: ["SERVER_PURCHASE", "RENEWAL", "UPGRADE"] }, amount: { lt: 0 } },
        _sum: { amount: true },
      })
    : [];
  const spentBy = new Map(spend.map((r) => [r.userId, -(r._sum.amount ?? 0)]));
  return (
    <UserManager
      isAdmin={isAdmin}
      viewerId={viewer.id}
      canInspect={isAdmin || perms.canViewAllServers}
      currency={s.currency}
      total={total}
      filters={{ q: sp.q ?? "", role: sp.role ?? "", status: sp.status ?? "", provider: sp.provider ?? "" }}
      users={users.map((u) =>
        buildUserRow(
          {
            id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, walletBalance: u.walletBalance, isActive: u.isActive,
            staffTitle: u.staffTitle, servers: u._count.servers, createdAt: u.createdAt, totalSpent: spentBy.get(u.id) ?? 0,
            providers: [...new Set([...u.accounts.map((a) => a.provider), ...(u.passwordHash ? ["email"] : [])])],
          },
          perms,
          isAdmin,
          rootId,
        ),
      )}
    />
  );
}
