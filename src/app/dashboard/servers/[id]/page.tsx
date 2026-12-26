import { customerTrialFields } from "@/lib/trial";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireUser, isStaff } from "@/lib/session";
import { getServerAccess } from "@/lib/access";
import { getEffectivePermissions, maskEmailForStaff } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { nextRun } from "@/lib/cron";
import { scheduleOffset } from "@/lib/scheduler";
import { openHoldTicket } from "@/lib/lifecycle";
import { customerNodeLabel, viewerProvisioner } from "@/lib/customer-safe";
import { cloudflareConfigured } from "@/lib/dns";
import { redactCrashDetail } from "@/lib/crash-detail";
import { ServerPanel } from "@/components/panel/server-panel";
import { getLocale, t } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLocale(), "panel.control") };
}

export default async function ServerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const lang = await getLocale();
  const access = await getServerAccess(id, user);
  if (!access) notFound();
  const [server, settings, backups, tasks, subUsers, mine, hold, crash] =await Promise.all([
    prisma.server.findUniqueOrThrow({ where: { id }, include: { node: true, owner: { select: { email: true, walletBalance: true } } } }),
    getSettings(),
    prisma.backup.findMany({ where: { serverId: id }, orderBy: { createdAt: "asc" } }),
    prisma.scheduledTask.findMany({ where: { serverId: id }, orderBy: { createdAt: "asc" } }),
    access.perms.subusers ? prisma.subUser.findMany({ where: { serverId: id }, orderBy: { createdAt: "asc" } }) : Promise.resolve([]),
    prisma.server.findMany({
      where: {
        status: { notIn: ["TERMINATED", "ARCHIVED"] },
        billingState: { not: "DELETED" },
        OR: [{ ownerId: user.id }, { subUsers: { some: { OR: [{ userId: user.id }, { email: user.email }] } } }, ...(isStaff(user) ? [{ id }] : [])],
      },
      select: { id: true, name: true, status: true },
      orderBy: { name: "asc" },
      take: 100,
    }),
    openHoldTicket(id),
    prisma.crashEvent.findFirst({ where: { serverId: id, createdAt: { gte: new Date(Date.now() - 86_400_000) } }, orderBy: { createdAt: "desc" } }),
  ]);
  const staffView = access.perms.staff && !access.perms.owner;
  const viewerPerms = getEffectivePermissions(user);
  const maskNet = staffView && !access.perms.seeNetwork;
  const maskOwner = staffView && user.role !== "ADMIN";
  return (
    <ServerPanel
      backHref={staffView ? "/admin/servers" : "/dashboard"}
      backLabel={staffView ? t(lang, "panel.backAdmin") : t(lang, "panel.backServices")}
      server={{
        id: server.id,
        name: server.name,
        status: server.status,
        edition: server.edition,
        software: server.software,
        version: server.version,
        ramGb: server.ramGb,
        cpuCores: server.vcpuCount ?? server.cpuCores,
        maxPlayers: server.maxPlayers,
        storageGb: server.storageGb,
        databases: server.databases,
        backupSlots: server.backupSlots,
        numericIp: maskNet && server.numericIp ? "***.***.***.***" : server.numericIp,
        port: server.port,
        subdomain: server.subdomain,
        provisioner: viewerProvisioner(server.provisioner, isStaff(user)),
        isExternal: server.isExternal,
        jvmPreset: server.jvmPreset,
        customJvmArgs: server.customJvmArgs,
        startupDirty: server.startupDirty,
        monthlyPrice: server.monthlyPrice,
        autoRenew: server.autoRenew,
        expiresAt: server.expiresAt?.toISOString() ?? null,
        suspendedReason: server.suspendedReason,
        nodeLabel: server.node ? customerNodeLabel(server.node, isStaff(user)) : null,
        ownerEmail: maskOwner ? maskEmailForStaff(server.owner.email, viewerPerms) : server.owner.email,
        javaVersion: server.javaVersion,
        bedrockEnabled: server.bedrockEnabled,
        billingState: server.billingState,
        graceEndsAt: server.graceEndsAt?.toISOString() ?? null,
        staffOnly: server.staffOnly,
        bedrockPort: server.bedrockPort,
        dnsStatus: server.dnsStatus,
        dnsError: server.dnsError,
        dnsAutomation: cloudflareConfigured(),
        listed: server.listed,
        listingBlurb: server.listingBlurb,
        listingBannerUrl: server.listingBannerUrl,
        presetId: server.presetId,
        ...customerTrialFields(server),
      }}
      perms={access.perms}
      backups={backups.map((b) => ({ id: b.id, name: b.name, sizeBytes: Number(b.sizeBytes), locked: b.locked, status: b.status, createdAt: b.createdAt.toISOString() }))}
      tasks={tasks.map((t) => ({
        id: t.id,
        name: t.name,
        cron: t.cron,
        action: t.action,
        payload: t.payload,
        enabled: t.enabled,
        parentId: t.parentId,
        lastRunAt: t.lastRunAt?.toISOString() ?? null,
        lastResult: t.lastResult,
        nextRun: nextRun(t.cron, new Date(), scheduleOffset())?.toISOString() ?? null,
      }))}
      subUsers={subUsers.map((u) => ({ id: u.id, email: u.email, linked: !!u.userId, canConsole: u.canConsole, canFiles: u.canFiles, canPower: u.canPower, canBackups: u.canBackups, canSettings: u.canSettings }))}
      currency={settings.currency}
      domainSuffix={settings.domainSuffix}
      walletBalance={access.perms.owner || user.role === "ADMIN" || (staffView && viewerPerms.canViewWalletBalances) ? server.owner.walletBalance : 0}
      servers={mine.map((s) => ({ id: s.id, name: s.name, status: s.status }))}
      holdTicketId={hold?.id ?? null}
      crash={crash ? { kind: crash.kind, restarted: crash.restarted, createdAt: crash.createdAt.toISOString(), detail: redactCrashDetail(crash.detail) } : null}
    />
  );
}
