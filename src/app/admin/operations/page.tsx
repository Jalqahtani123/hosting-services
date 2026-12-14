import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { dockerPing } from "@/lib/provisioner/docker";
import { pteroConfigured } from "@/lib/provisioner/pterodactyl";
import { Operations } from "@/components/admin/operations";

export const metadata: Metadata = { title: "Operations" };

export default async function OperationsPage() {
  await requireAdmin();
  const [s, nodes, promos, counts, docker] = await Promise.all([
    getSettings(),
    prisma.node.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.promoCode.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.server.groupBy({ by: ["nodeId"], _count: true, _sum: { ramGb: true }, where: { status: { not: "TERMINATED" }, countsTowardPool: true } }),
    dockerPing(),
  ]);
  return (
    <Operations
      currency={s.currency}
      env={{ mode: process.env.PROVISIONER_MODE ?? "mock", docker, pterodactyl: pteroConfigured() }}
      nodes={nodes.map((n) => {
        const c = counts.find((x) => x.nodeId === n.id);
        return {
          id: n.id, name: n.name, region: n.region, flag: n.flag, publicIp: n.publicIp, internalHost: n.internalHost, provisioner: n.provisioner, externalRef: n.externalRef,
          maxSlots: n.maxSlots, maxRamGb: n.maxRamGb, portRangeFrom: n.portRangeFrom, portRangeTo: n.portRangeTo, status: n.status, usedSlots: c?._count ?? 0, usedRamGb: c?._sum.ramGb ?? 0,
        };
      })}
      promos={promos.map((p) => ({ id: p.id, code: p.code, type: p.type, value: p.value, maxUses: p.maxUses, uses: p.uses, expiresAt: p.expiresAt?.toISOString() ?? null, active: p.active }))}
      webhooks={{ webhookSignups: s.webhookSignups ?? "", webhookTopups: s.webhookTopups ?? "", webhookOrders: s.webhookOrders ?? "", webhookTickets: s.webhookTickets ?? "", webhookBilling: s.webhookBilling ?? "" }}
    />
  );
}
