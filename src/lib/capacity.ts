import "server-only";
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "./prisma";
import { computeCapacity, effectiveCapacity, type EffectiveCapacity, type NodeCapacity } from "./capacity-math";

type Db = PrismaClient | Prisma.TransactionClient;

/** Servers that consume pool capacity: everything not terminated and not explicitly excluded. */
export const POOL_FILTER: Prisma.ServerWhereInput = { status: { not: "TERMINATED" }, countsTowardPool: true };

export async function getCapacity(db: Db = prisma): Promise<EffectiveCapacity & { nodes: NodeCapacity[] }> {
  const [settings, servers, nodes] = await Promise.all([
    db.siteSettings.findUnique({ where: { id: "default" } }),
    db.server.findMany({ where: POOL_FILTER, select: { ramGb: true, nodeId: true } }),
    db.node.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);
  const global = computeCapacity(settings?.maxSlots ?? 10, settings?.maxRamGb ?? 24, servers);
  const nodeCaps: NodeCapacity[] = nodes.map((n) => ({
    id: n.id,
    name: n.name,
    status: n.status,
    ...computeCapacity(n.maxSlots, n.maxRamGb, servers.filter((s) => s.nodeId === n.id)),
  }));
  return { ...effectiveCapacity(global, nodeCaps), nodes: nodeCaps };
}
