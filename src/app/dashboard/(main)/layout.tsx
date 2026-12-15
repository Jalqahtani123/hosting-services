import type { ReactNode } from "react";
import { HeaderWallet } from "@/components/dashboard/header-wallet";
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
        <HeaderWallet label={formatMoney(user.walletBalance, s.currency)} />
        </>
      }
    >
      {children}
    </AppShell>
  );
}
