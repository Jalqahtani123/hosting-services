import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { dockerPing } from "@/lib/provisioner/docker";
import { pteroConfigured } from "@/lib/provisioner/pterodactyl";
import { Operations } from "@/components/admin/operations";
import { portPoolConfig } from "@/lib/ports";
import { cloudflareConfigured } from "@/lib/dns";
import { hostDisk } from "@/lib/disk-guard";
import { stripeConfigured } from "@/lib/stripe";
import { oauthEnabled } from "@/auth.config";
import { discordRoleSyncEnabled } from "@/lib/discord-roles";
import { offsiteConfig } from "@/lib/offsite";
import { sftpEnabled } from "@/lib/sftp-server";

export const metadata: Metadata = { title: "Operations" };

export default async function OperationsPage() {
  await requireAdmin();
  const [s, nodes, promos, counts, docker, portUse] = await Promise.all([
    getSettings(),
    prisma.node.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.promoCode.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.server.groupBy({ by: ["nodeId"], _count: true, _sum: { ramGb: true }, where: { status: { not: "TERMINATED" }, countsTowardPool: true } }),
    dockerPing(),
    prisma.server.groupBy({ by: ["nodeId"], _count: true, where: { status: { not: "TERMINATED" }, port: { not: null } } }),
  ]);
  const pool = portPoolConfig();
  return (
    <Operations
      currency={s.currency}
      env={{ mode: process.env.PROVISIONER_MODE ?? "mock", docker, pterodactyl: pteroConfigured(), integrations: { "Cloudflare DNS": cloudflareConfigured(), "Stripe checkout": stripeConfigured(), "Discord login": oauthEnabled.discord, "Discord role sync": discordRoleSyncEnabled(), "S3 / R2 off-site": !!offsiteConfig(), "Built-in SFTP": sftpEnabled() } }}
      portPool={{
        ...pool,
        cloudflare: cloudflareConfigured(),
        domainSuffix: s.domainSuffix,
        nodes: nodes.map((n) => ({ name: n.name, from: n.portRangeFrom, to: n.portRangeTo, used: portUse.find((u) => u.nodeId === n.id)?._count ?? 0 })),
      }}
      nodes={nodes.map((n) => {
        const c = counts.find((x) => x.nodeId === n.id);
        return {
          id: n.id, name: n.name, region: n.region, flag: n.flag, publicIp: n.publicIp, internalHost: n.internalHost, provisioner: n.provisioner, externalRef: n.externalRef,
          maxSlots: n.maxSlots, maxRamGb: n.maxRamGb, portRangeFrom: n.portRangeFrom, portRangeTo: n.portRangeTo, status: n.status, usedSlots: c?._count ?? 0, usedRamGb: c?._sum.ramGb ?? 0,
        };
      })}
      promos={promos.map((p) => ({ id: p.id, code: p.code, type: p.type, value: p.value, maxUses: p.maxUses, uses: p.uses, expiresAt: p.expiresAt?.toISOString() ?? null, active: p.active }))}
      growth={{
        referralReward: s.referralReward,
        referralFriendBonus: s.referralFriendBonus,
        promoBarEnabled: s.promoBarEnabled,
        promoBarText: s.promoBarText ?? "",
        promoBarTextAr: s.promoBarTextAr ?? "",
        promoBarCode: s.promoBarCode ?? "",
        alertRamPercent: s.alertRamPercent,
        alertTpsBelow: s.alertTpsBelow,
        diskGuardMinGb: s.diskGuardMinGb,
        disk: hostDisk(),
      }}
      webhooks={{ webhookSignups: s.webhookSignups ?? "", webhookTopups: s.webhookTopups ?? "", webhookOrders: s.webhookOrders ?? "", webhookTickets: s.webhookTickets ?? "", webhookBilling: s.webhookBilling ?? "" }}
    />
  );
}
