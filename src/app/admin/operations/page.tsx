import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { dockerPing } from "@/lib/provisioner/docker";
import { pteroConfigured } from "@/lib/provisioner/pterodactyl";
import { Operations } from "@/components/admin/operations";
import { cloudflareConfigured } from "@/lib/dns";
import { stripeConfigured } from "@/lib/stripe";
import { oauthEnabled } from "@/auth.config";
import { discordRoleSyncEnabled } from "@/lib/discord-roles";
import { offsiteConfig } from "@/lib/offsite";
import { sftpEnabled } from "@/lib/sftp-server";
import { demoModeFlag, isDemoActive, isSandboxMode } from "@/lib/sandbox-mode";
import { collectHealthPills } from "@/lib/health-probes";

export const metadata: Metadata = { title: "Operations" };

export default async function OperationsPage() {
  await requireAdmin();
  const [s, nodes, counts, docker] = await Promise.all([
    getSettings(),
    prisma.node.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.server.groupBy({ by: ["nodeId"], _count: true, _sum: { ramGb: true }, where: { status: { notIn: ["TERMINATED", "ARCHIVED"] }, countsTowardPool: true } }),
    dockerPing(),
  ]);
  const webhookSet = [s.webhookSignups, s.webhookTopups, s.webhookOrders, s.webhookTickets, s.webhookBilling].some(Boolean);
  const health = await collectHealthPills({ discordConfigured: webhookSet || oauthEnabled.discord || discordRoleSyncEnabled() });
  return (
    <Operations
      health={health}
      demo={{ active: isDemoActive(process.env, s.demoDisabled), disabledByAdmin: s.demoDisabled, envWouldEnable: isSandboxMode(process.env), envFlag: demoModeFlag(process.env) }}
      env={{ mode: process.env.PROVISIONER_MODE || "docker", docker, pterodactyl: pteroConfigured(), integrations: { "Cloudflare DNS": cloudflareConfigured(), "Stripe checkout": stripeConfigured(), "Discord login": oauthEnabled.discord, "Discord role sync": discordRoleSyncEnabled(), "S3 / R2 off-site": !!offsiteConfig(), "Built-in SFTP": sftpEnabled() } }}
      nodes={nodes.map((n) => {
        const c = counts.find((x) => x.nodeId === n.id);
        return {
          id: n.id, name: n.name, region: n.region, flag: n.flag, publicIp: n.publicIp, internalHost: n.internalHost, provisioner: n.provisioner, externalRef: n.externalRef,
          maxSlots: n.maxSlots, maxRamGb: n.maxRamGb, portRangeFrom: n.portRangeFrom, portRangeTo: n.portRangeTo, status: n.status, usedSlots: c?._count ?? 0, usedRamGb: c?._sum.ramGb ?? 0,
        };
      })}
      webhooks={{ webhookSignups: s.webhookSignups ?? "", webhookTopups: s.webhookTopups ?? "", webhookOrders: s.webhookOrders ?? "", webhookTickets: s.webhookTickets ?? "", webhookBilling: s.webhookBilling ?? "" }}
    />
  );
}
