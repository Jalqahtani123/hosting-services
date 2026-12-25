import type { ReactNode } from "react";
import { HeaderWallet } from "@/components/dashboard/header-wallet";
import { requireUser, isStaff } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { formatMoney } from "@/lib/money";
import { AppShell } from "@/components/app-shell";
import type { NavItem } from "@/components/nav-links";
import { prisma } from "@/lib/prisma";
import { NotificationBell } from "@/components/dashboard/notices";
import { DeletionRequestCard } from "@/components/dashboard/deletion-request-card";
import { LangSwitch } from "@/components/storefront/lang-switch";
import { getLocale, t } from "@/lib/i18n";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const [user, s, lang] = await Promise.all([requireUser(), getSettings(), getLocale()]);
  const unread = await prisma.notification.count({ where: { userId: user.id, readAt: null } });
  const req = await prisma.accountDeletionRequest.findFirst({ where: { userId: user.id, status: "PENDING" }, orderBy: { createdAt: "desc" } });
  const pendingDeletion = req ? { id: req.id, reason: req.reason, createdAt: req.createdAt.toISOString(), walletBalance: req.walletBalance, lifetimeSpend: req.lifetimeSpend, activeServers: req.activeServers } : null;
  const nav: NavItem[] = [
    { href: "/dashboard", label: t(lang, "nav.overview"), icon: "LayoutDashboard", exact: true },
    { href: "/configure", label: t(lang, "nav.deploy"), icon: "Rocket" },
    { href: "/dashboard/wallet", label: t(lang, "nav.wallet"), icon: "Wallet" },
    { href: "/dashboard/support", label: t(lang, "nav.support"), icon: "LifeBuoy" },
    { href: "/dashboard/account", label: t(lang, "nav.account"), icon: "UserCog" },
    ...(isStaff(user) ? [{ href: "/admin", label: t(lang, "nav.adminPanel"), icon: "Shield" } as NavItem] : []),
  ];
  return (
    <AppShell
      brand={s.brandName}
      logoUrl={s.logoUrl}
      nav={nav}
      user={user}
      lang={lang}
      topRight={
        <>
        <LangSwitch lang={lang} variant="app" />
        <NotificationBell count={unread} />
        <HeaderWallet label={formatMoney(user.walletBalance, s.currency)} />
        </>
      }
    >
      {pendingDeletion && <DeletionRequestCard request={pendingDeletion} currency={s.currency} />}
      {children}
    </AppShell>
  );
}
