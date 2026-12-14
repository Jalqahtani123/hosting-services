import type { Metadata } from "next";
import type { Prisma } from "@prisma/client";
import { requireStaff } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { UserManager } from "@/components/admin/user-manager";

export const metadata: Metadata = { title: "Users & wallets" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string; role?: string; status?: string; provider?: string }> }) {
  const viewer = await requireStaff();
  const sp = await searchParams;
  const where: Prisma.UserWhereInput = {
    ...(sp.q ? { OR: [{ email: { contains: sp.q, mode: "insensitive" } }, { name: { contains: sp.q, mode: "insensitive" } }, { discordUsername: { contains: sp.q, mode: "insensitive" } }] } : {}),
    ...(sp.role && ["USER", "STAFF", "ADMIN"].includes(sp.role) ? { role: sp.role as "USER" } : {}),
    ...(sp.status && ["ACTIVE", "SUSPENDED"].includes(sp.status) ? { status: sp.status as "ACTIVE" } : {}),
    ...(sp.provider === "email" ? { passwordHash: { not: null } } : sp.provider ? { accounts: { some: { provider: sp.provider } } } : {}),
  };
  const [s, users, total] = await Promise.all([
    getSettings(),
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 300,
      include: { accounts: { select: { provider: true } }, _count: { select: { servers: { where: { status: { not: "TERMINATED" } } } } } },
    }),
    prisma.user.count({ where }),
  ]);
  return (
    <UserManager
      isAdmin={viewer.role === "ADMIN"}
      viewerId={viewer.id}
      currency={s.currency}
      total={total}
      filters={{ q: sp.q ?? "", role: sp.role ?? "", status: sp.status ?? "", provider: sp.provider ?? "" }}
      users={users.map((u) => ({
        id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, walletBalance: u.walletBalance, servers: u._count.servers,
        providers: [...new Set([...u.accounts.map((a) => a.provider), ...(u.passwordHash ? ["email"] : [])])], createdAt: u.createdAt.toISOString(),
      }))}
    />
  );
}
