import type { Metadata } from "next";
import { pageGate } from "@/lib/page-gate";
import { maskEmailForStaff, maskIp } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { portPoolView } from "@/lib/ports";
import { getSettings } from "@/lib/settings";
import { isGhostOrExternal } from "@/lib/server-record";
import { serverScope } from "@/lib/staff-scope";
import { listCraftyCommands } from "@/lib/crafty";
import { vcpuStatus } from "@/lib/vcpu-status";
import Link from "next/link";
import { serverHasZipFolder } from "@/lib/server-zip";
import { ServerBoard } from "@/components/admin/server-board";

export const metadata: Metadata = { title: "Servers & nodes" };

export default async function AdminServersPage() {
  const { user, perms } = await pageGate("canViewAllServers");
  const isAdmin = user.role === "ADMIN";
  const [s, servers, users, nodes, archivedRows] = await Promise.all([
    getSettings(),
    prisma.server.findMany({ where: { status: { notIn: ["TERMINATED", "ARCHIVED"] }, ...serverScope(user) }, include: { owner: { select: { name: true, email: true } }, node: { select: { name: true, flag: true } } }, orderBy: { createdAt: "desc" } }),
    // Only the Admin gets the full user list (reassign / import); staff just see the owners of the servers.
    isAdmin ? prisma.user.findMany({ select: { id: true, name: true, email: true }, orderBy: { createdAt: "asc" }, take: 1000 }) : Promise.resolve([] as { id: string; name: string | null; email: string }[]),
    prisma.node.findMany({ orderBy: { sortOrder: "asc" } }),
    // Archived servers are an ADMIN-only view; staff never see them.
    isAdmin ? prisma.server.findMany({ where: { status: "ARCHIVED" }, include: { owner: { select: { name: true, email: true } } }, orderBy: { archivedAt: "desc" } }) : Promise.resolve([]),
  ]);
  const commands = servers.some((x) => x.provisioner === "CRAFTY" && x.craftyId) ? await listCraftyCommands() : null;
  // Only the admin sees the ZIP link; it shows only when the data folder really exists (same lookup as the download route).
  const folders = isAdmin ? await Promise.all(servers.map((x) => serverHasZipFolder(x))) : servers.map(() => false);
  return (
    <>
    {isAdmin && (
      <div className="mb-3 flex justify-end">
        <Link href="/admin/servers/new-trial" className="btn-ghost btn-sm" data-testid="new-trial-link">Create custom / free trial server</Link>
      </div>
    )}
    <ServerBoard
      isAdmin={isAdmin}
      archived={archivedRows.map((x) => ({
        id: x.id, name: x.name, slug: x.slug, ownerLabel: x.owner.name ?? x.owner.email, software: x.software, version: x.version, ramGb: x.ramGb,
        archivedAt: x.archivedAt?.toISOString() ?? null, archivedSubdomain: x.archivedSubdomain, hasFolder: !!x.archivedPath, billingState: x.billingState, expiresAt: x.expiresAt?.toISOString() ?? null,
      }))}
      perms={{ power: perms.canPowerServers, template: perms.canCloneTemplates, broadcast: perms.canBroadcastMaintenance, viewAll: perms.canViewAllServers, console: perms.canSendConsoleCommands }}
      currency={s.currency}
      domainSuffix={s.domainSuffix}
      servers={servers.map((x, i) => ({
        id: x.id, name: x.name, status: x.status, software: x.software, version: x.version, ramGb: x.ramGb, cpuCores: x.cpuCores, storageGb: x.storageGb,
        backupSlots: x.backupSlots, numericIp: maskIp(x.numericIp, perms), port: x.port, subdomain: x.subdomain, ownerId: x.ownerId, ownerLabel: x.owner.name ?? maskEmailForStaff(x.owner.email, perms),
        nodeId: x.nodeId, nodeLabel: x.node ? `${x.node.flag} ${x.node.name}` : null, provisioner: x.provisioner, isExternal: x.isExternal,
        countsTowardPool: x.countsTowardPool, monthlyPrice: x.monthlyPrice, expiresAt: x.expiresAt?.toISOString() ?? null, suspendedReason: x.suspendedReason,
        billingState: x.billingState, graceEndsAt: x.graceEndsAt?.toISOString() ?? null, staffOnly: x.staffOnly, showOnStatus: x.showOnStatus,
        lastPlayers: x.lastPlayers, lastMaxPlayers: x.lastMaxPlayers, ghost: isGhostOrExternal(x), hasFolder: folders[i],
        bedrockPort: x.bedrockPort, dnsStatus: x.dnsStatus, dnsError: x.dnsError,
        vcpu: vcpuStatus({ provisioner: x.provisioner, vcpuCount: x.vcpuCount, cpuCores: x.cpuCores, craftyCommand: x.craftyId ? commands?.get(x.craftyId) ?? null : null }),
      }))}
      users={isAdmin ? users : [...new Map(servers.map((x) => [x.ownerId, { id: x.ownerId, name: x.owner.name, email: maskEmailForStaff(x.owner.email, perms) }])).values()]}
      portPool={portPoolView(nodes)}
      nodes={nodes.map((n) => ({ id: n.id, name: n.name, flag: n.flag, region: n.region, status: n.status, maxSlots: n.maxSlots, maxRamGb: n.maxRamGb, provisioner: n.provisioner }))}
    />
    </>
  );
}
