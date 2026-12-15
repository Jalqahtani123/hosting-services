"use server";

import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { getEffectivePermissions, maskEmailForStaff } from "@/lib/rbac";
import { staffServerFilter } from "@/lib/staff-server-access";
import { pageItemsFor, rankItems, searchScopes, type PaletteItem } from "@/lib/command-search";

/**
 * One server action behind the global Ctrl+K palette. Permissions are enforced HERE (never trust the client):
 * pages are filtered like the sidebars, servers/tickets/modes/users are scoped by role + staff permissions,
 * and user emails are masked per the viewer's permissions.
 */
export async function commandSearch(query: string): Promise<PaletteItem[]> {
  const user = await getSessionUser();
  if (!user || !user.isActive) return [];
  const q = String(query ?? "").trim().slice(0, 80);
  const perms = getEffectivePermissions(user);
  const viewer = { role: user.role, perms };
  const scope = searchScopes(viewer);
  const like = q ? { contains: q, mode: "insensitive" as const } : undefined;
  const take = q ? 8 : 5;

  const [servers, tickets, modes, users] = await Promise.all([
    prisma.server.findMany({
      where: {
        status: { notIn: ["TERMINATED", "ARCHIVED"] },
        billingState: { not: "DELETED" },
        // AND-ed so the name filter can never widen the ownership / staff-assignment scope.
        AND: [
          scope.allServers
            ? staffServerFilter(user)
            : { OR: [{ ownerId: user.id }, { subUsers: { some: { OR: [{ userId: user.id }, { email: user.email }] } } }] },
          ...(like ? [{ OR: [{ name: like }, { subdomain: like }] }] : []),
        ],
      },
      select: { id: true, name: true, status: true, subdomain: true, ownerId: true },
      orderBy: { updatedAt: "desc" },
      take,
    }),
    prisma.ticket.findMany({
      where: {
        ...(scope.allTickets ? (q ? {} : { status: "OPEN" as const }) : { userId: user.id }),
        ...(like ? { OR: [{ subject: like }, ...(/^#?\d+$/.test(q) ? [{ id: Number(q.replace("#", "")) }] : [])] } : {}),
      },
      select: { id: true, subject: true, status: true, userId: true },
      orderBy: { updatedAt: "desc" },
      take,
    }),
    scope.modes
      ? prisma.networkShowcaseServer.findMany({
          where: like ? { OR: [{ nameEn: like }, { nameAr: like }, { slug: like }] } : {},
          select: { id: true, nameEn: true, slug: true, categoryBadgeEn: true },
          orderBy: { sortOrder: "asc" },
          take,
        })
      : Promise.resolve([]),
    scope.users && q
      ? prisma.user.findMany({
          where: { OR: [{ email: like }, { name: like }] },
          select: { id: true, name: true, email: true, role: true },
          orderBy: { createdAt: "desc" },
          take,
        })
      : Promise.resolve([]),
  ]);

  const items: PaletteItem[] = [
    ...pageItemsFor(viewer),
    ...servers.map<PaletteItem>((s) => ({
      id: `server:${s.id}`,
      kind: "server",
      label: s.name,
      sub: [s.status.toLowerCase(), s.subdomain].filter(Boolean).join(" · "),
      href: `/dashboard/servers/${s.id}`,
    })),
    ...tickets.map<PaletteItem>((t) => ({
      id: `ticket:${t.id}`,
      kind: "ticket",
      label: `#${t.id} ${t.subject}`,
      sub: t.status.toLowerCase(),
      href: t.userId === user.id ? `/dashboard/support?ticket=${t.id}` : `/admin/tickets?ticket=${t.id}`,
    })),
    ...modes.map<PaletteItem>((m) => ({ id: `mode:${m.id}`, kind: "mode", label: m.nameEn, sub: m.categoryBadgeEn, href: "/admin/network", keywords: m.slug })),
    ...users.map<PaletteItem>((u) => ({
      id: `user:${u.id}`,
      kind: "user",
      label: u.name ?? maskEmailForStaff(u.email, perms),
      sub: u.name ? maskEmailForStaff(u.email, perms) : u.role.toLowerCase(),
      href: `/admin/users/${u.id}/view`,
    })),
  ];
  // Servers/tickets/modes/users were already filtered in SQL; ranking orders them, pages are matched here.
  return q ? rankItems(items, q, 40) : items.filter((i) => i.kind !== "user").slice(0, 40);
}
