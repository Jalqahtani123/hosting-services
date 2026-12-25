import type { ReactNode } from "react";
import { requireStaff } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { getEffectivePermissions, type PermissionKey } from "@/lib/rbac";
import { showCraftyTab } from "@/lib/admin-nav";
import { craftyConfigured } from "@/lib/crafty";
import { AppShell } from "@/components/app-shell";
import type { NavItem } from "@/components/nav-links";
import { I18nProvider } from "@/components/i18n-provider";

/** Sidebar entry visible to ADMIN always, to STAFF when any listed permission is granted (empty = every staff member). */
type Entry = NavItem & { anyOf?: PermissionKey[]; adminOnly?: boolean };

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const [user, s] = await Promise.all([requireStaff(), getSettings()]);
  const admin = user.role === "ADMIN";
  const perms = getEffectivePermissions(user);
  const openTickets = admin || perms.canViewTickets ? await prisma.ticket.count({ where: { status: "OPEN" } }) : 0;
  const showCrafty = showCraftyTab(process.env.PROVISIONER_MODE, craftyConfigured());
  const entries: Entry[] = [
    { href: "/admin", label: "Command center", icon: "Gauge", exact: true },
    { href: "/admin/servers", label: "Servers & nodes", icon: "Server", anyOf: ["canViewAllServers"] },
    { href: "/admin/users", label: "Users & wallets", icon: "Users", anyOf: ["canViewCustomerEmail", "canViewWalletBalances"] },
    { href: "/admin/tickets", label: "Support desk", icon: "Ticket", count: openTickets, anyOf: ["canViewTickets", "canViewTopUpReceipts", "canManageGraceHolds"] },
    ...(showCrafty ? [{ href: "/admin/crafty", label: "Crafty monitor", icon: "Radar", anyOf: ["canViewCraftyMonitor"] } as Entry] : []),
    { href: "/admin/network", label: "Network showcase", icon: "Network", anyOf: ["canManageNetworkShowcase"] },
    { href: "/admin/ports", label: "Port & server map", icon: "Cable", anyOf: ["canViewPortScanner"] },
    { href: "/admin/plans", label: "Plans & pricing", icon: "Layers", adminOnly: true },
    { href: "/admin/presets", label: "Preset builder", icon: "Boxes", adminOnly: true },
    { href: "/admin/appearance", label: "Appearance", icon: "Palette", adminOnly: true },
    { href: "/admin/settings", label: "Promos & growth", icon: "SlidersHorizontal", adminOnly: true },
    { href: "/admin/operations", label: "Operations", icon: "Settings2", adminOnly: true },
    { href: "/admin/topups", label: "Top-ups & card audit", icon: "Wallet", adminOnly: true },
    { href: "/admin/audit", label: "Audit log", icon: "ScrollText", adminOnly: true },
    { href: "/dashboard", label: "My dashboard", icon: "LayoutDashboard", exact: true },
  ];
  const nav: NavItem[] = entries
    .filter((e) => admin || (!e.adminOnly && (!e.anyOf || e.anyOf.some((k) => perms[k]))))
    .map(({ anyOf: _anyOf, adminOnly: _adminOnly, ...item }) => item);
  return (
    // Admin is English-only: it stays left-to-right even when the visitor's language cookie is Arabic.
    <I18nProvider lang="en">
      <AppShell brand={s.brandName} logoUrl={s.logoUrl} nav={nav} user={user} badge={admin ? "OWNER" : (user.staffTitle ?? "STAFF")} lang="en">
        {children}
      </AppShell>
    </I18nProvider>
  );
}
