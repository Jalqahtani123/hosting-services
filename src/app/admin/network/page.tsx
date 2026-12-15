import type { Metadata } from "next";
import { requirePermission } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { listOwnerCraftyServers } from "@/actions/admin/network";
import { NetworkManager } from "@/components/admin/network-manager";
import type { AdminNetworkMode } from "@/lib/network-modes";

export const metadata: Metadata = { title: "Network showcase" };
export const dynamic = "force-dynamic";

export default async function NetworkAdminPage() {
  await requirePermission("canManageNetworkShowcase");
  const [rows, crafty] = await Promise.all([prisma.networkShowcaseServer.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }), listOwnerCraftyServers()]);
  const modes: AdminNetworkMode[] = rows.map((m) => ({
    id: m.id,
    slug: m.slug,
    nameEn: m.nameEn,
    nameAr: m.nameAr,
    categoryBadgeEn: m.categoryBadgeEn,
    categoryBadgeAr: m.categoryBadgeAr,
    descriptionEn: m.descriptionEn,
    descriptionAr: m.descriptionAr,
    accentColor: m.accentColor,
    iconName: m.iconName,
    connectAddress: m.connectAddress,
    supportedVersions: m.supportedVersions,
    pingSource: m.pingSource,
    craftyServerId: m.craftyServerId,
    pingHost: m.pingHost,
    pingPort: m.pingPort,
    cachedOnlinePlayers: m.cachedOnlinePlayers,
    cachedMaxPlayers: m.cachedMaxPlayers,
    cachedOnline: m.cachedOnline,
    lastPingedAt: m.lastPingedAt ? m.lastPingedAt.toISOString() : null,
    isFeatured: m.isFeatured,
    isVisible: m.isVisible,
    sortOrder: m.sortOrder,
  }));
  return <NetworkManager initial={modes} crafty={crafty.ok ? (crafty.data ?? []) : []} />;
}
