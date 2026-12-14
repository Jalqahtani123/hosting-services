import type { ReactNode } from "react";
import { requireStaff } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { AppShell } from "@/components/app-shell";
import type { NavItem } from "@/components/nav-links";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const [user, s, openTickets] = await Promise.all([
    requireStaff(),
    getSettings(),
    prisma.ticket.count({ where: { status: "OPEN" } }),
  ]);
  const admin = user.role === "ADMIN";
  const nav: NavItem[] = [
    { href: "/admin", label: "Command center", icon: "Gauge", exact: true },
    { href: "/admin/servers", label: "Servers & nodes", icon: "Server" },
    { href: "/admin/users", label: "Users & wallets", icon: "Users" },
    { href: "/admin/tickets", label: "Support desk", icon: "Ticket", count: openTickets },
    { href: "/admin/crafty", label: "Crafty monitor", icon: "Radar" },
    ...(admin
      ? ([
          { href: "/admin/plans", label: "Plan studio", icon: "Layers" },
          { href: "/admin/presets", label: "Preset builder", icon: "Boxes" },
          { href: "/admin/appearance", label: "Appearance", icon: "Palette" },
          { href: "/admin/operations", label: "Operations", icon: "Settings2" },
          { href: "/admin/audit", label: "Audit log", icon: "ScrollText" },
        ] as NavItem[])
      : []),
    { href: "/dashboard", label: "My dashboard", icon: "LayoutDashboard", exact: true },
  ];
  return (
    <AppShell brand={s.brandName} logoUrl={s.logoUrl} nav={nav} user={user} badge={admin ? "ADMIN" : "STAFF"}>
      {children}
    </AppShell>
  );
}
