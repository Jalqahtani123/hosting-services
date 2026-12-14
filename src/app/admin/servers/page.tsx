import type { Metadata } from "next";
import { requireStaff } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { ServerBoard } from "@/components/admin/server-board";

export const metadata: Metadata = { title: "Servers & nodes" };

export default async function AdminServersPage() {
  const user = await requireStaff();
  const [s, servers, users, nodes] = await Promise.all([
    getSettings(),
    prisma.server.findMany({ where: { status: { not: "TERMINATED" } }, include: { owner: { select: { name: true, email: true } }, node: { select: { name: true, flag: true } } }, orderBy: { createdAt: "desc" } }),
    prisma.user.findMany({ select: { id: true, name: true, email: true }, orderBy: { createdAt: "asc" }, take: 1000 }),
    prisma.node.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);
  return (
    <ServerBoard
      isAdmin={user.role === "ADMIN"}
      currency={s.currency}
      domainSuffix={s.domainSuffix}
      servers={servers.map((x) => ({
        id: x.id, name: x.name, status: x.status, software: x.software, version: x.version, ramGb: x.ramGb, cpuCores: x.cpuCores, storageGb: x.storageGb,
        backupSlots: x.backupSlots, numericIp: x.numericIp, port: x.port, subdomain: x.subdomain, ownerId: x.ownerId, ownerLabel: x.owner.name ?? x.owner.email,
        nodeId: x.nodeId, nodeLabel: x.node ? `${x.node.flag} ${x.node.name}` : null, provisioner: x.provisioner, isExternal: x.isExternal,
        countsTowardPool: x.countsTowardPool, monthlyPrice: x.monthlyPrice, expiresAt: x.expiresAt?.toISOString() ?? null, suspendedReason: x.suspendedReason,
        billingState: x.billingState, graceEndsAt: x.graceEndsAt?.toISOString() ?? null, staffOnly: x.staffOnly,
        bedrockPort: x.bedrockPort, dnsStatus: x.dnsStatus, dnsError: x.dnsError,
      }))}
      users={users}
      nodes={nodes.map((n) => ({ id: n.id, name: n.name, flag: n.flag, region: n.region, status: n.status, maxSlots: n.maxSlots, maxRamGb: n.maxRamGb, provisioner: n.provisioner }))}
    />
  );
}
