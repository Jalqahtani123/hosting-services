import type { ReactNode } from "react";
import { Wallet } from "lucide-react";
import Link from "next/link";
import { requireUser, isStaff } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { formatMoney } from "@/lib/money";
import { AppShell } from "@/components/app-shell";
import type { NavItem } from "@/components/nav-links";
import { prisma } from "@/lib/prisma";
import { NotificationBell } from "@/components/dashboard/notices";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const [user, s] = await Promise.all([requireUser(), getSettings()]);
  const unread = await prisma.notification.count({ where: { userId: user.id, readAt: null } });
  const nav: NavItem[] = [
    { href: "/dashboard", label: "Overview", icon: "LayoutDashboard", exact: true },
    { href: "/dashboard/deploy", label: "Deploy server", icon: "Rocket" },
    { href: "/dashboard/wallet", label: "Wallet", icon: "Wallet" },
    { href: "/dashboard/support", label: "Support", icon: "LifeBuoy" },
    { href: "/dashboard/account", label: "Account", icon: "UserCog" },
    ...(isStaff(user) ? [{ href: "/admin", label: "Admin panel", icon: "Shield" } as NavItem] : []),
  ];
  return (
    <AppShell
      brand={s.brandName}
      logoUrl={s.logoUrl}
      nav={nav}
      user={user}
      topRight={
        <>
        <NotificationBell count={unread} />
        <Link href="/dashboard/wallet" className="btn-ghost btn-sm">
          <Wallet className="h-3.5 w-3.5 text-brand" /> {formatMoney(user.walletBalance, s.currency)}
        </Link>
        </>
      }
    >
      {children}
    </AppShell>
  );
}
