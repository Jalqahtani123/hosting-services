import "server-only";
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "./prisma";
import { diskGuardTripped } from "./disk-guard";
import { ramGuardActive } from "./ram-guard";
import { computeCapacity, computeSpots, sellableLimit, effectiveCapacity, type EffectiveCapacity, type NodeCapacity } from "./capacity-math";

type Db = PrismaClient | Prisma.TransactionClient;

/** Servers that consume pool capacity: everything not terminated and not explicitly excluded. */
export const POOL_FILTER: Prisma.ServerWhereInput = { status: { notIn: ["TERMINATED", "ARCHIVED"] }, billingState: { not: "DELETED" }, countsTowardPool: true };

/** Servers occupying a customer hosting spot (grace-period servers keep their spot until deleted). */
export const SPOT_FILTER: Prisma.ServerWhereInput = { ...POOL_FILTER, staffOnly: false };

export async function getCapacity(db: Db = prisma): Promise<EffectiveCapacity & { nodes: NodeCapacity[]; diskPaused: boolean; ramPaused: boolean }> {
  const [settings, servers, nodes] = await Promise.all([
    db.siteSettings.findUnique({ where: { id: "default" } }),
    db.server.findMany({ where: POOL_FILTER, select: { ramGb: true, nodeId: true, staffOnly: true } }),
    db.node.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);
  const global = computeCapacity(sellableLimit(settings?.maxSlots), settings?.maxRamGb ?? 24, servers);
  const nodeCaps: NodeCapacity[] = nodes.map((n) => ({
    id: n.id,
    name: n.name,
    status: n.status,
    ...computeCapacity(sellableLimit(n.maxSlots), n.maxRamGb, servers.filter((s) => s.nodeId === n.id)),
  }));
  const spots = computeSpots(sellableLimit(settings?.maxCustomerSpots), servers.filter((s) => !s.staffOnly).length);
  const eff = effectiveCapacity(global, nodeCaps, spots);
  // ZimaOS Host Disk Guard: pause new orders while the data disk is below the admin's free-space floor.
  const diskPaused = diskGuardTripped(settings?.diskGuardMinGb ?? 15);
  // Host RAM Guard: same idea for free memory (os.freemem) — 0 = off.
  const ramPaused = ramGuardActive(settings?.ramGuardMinFreeGb ?? 1);
  if (diskPaused || ramPaused) return { ...eff, remainingSlots: 0, remainingRamGb: 0, outOfStock: true, nodes: nodeCaps, diskPaused, ramPaused };
  return { ...eff, nodes: nodeCaps, diskPaused, ramPaused };
}
