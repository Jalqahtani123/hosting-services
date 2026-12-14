import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getServerAccess } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { nextRun } from "@/lib/cron";
import { scheduleOffset } from "@/lib/scheduler";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { ControlCenter } from "@/components/server/control-center";

export const metadata: Metadata = { title: "Server control center" };

export default async function ServerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const access = await getServerAccess(id, user);
  if (!access) notFound();
  const [server, settings, backups, tasks, subUsers] = await Promise.all([
    prisma.server.findUniqueOrThrow({ where: { id }, include: { node: true, owner: { select: { email: true, walletBalance: true } } } }),
    getSettings(),
    prisma.backup.findMany({ where: { serverId: id }, orderBy: { createdAt: "asc" } }),
    prisma.scheduledTask.findMany({ where: { serverId: id }, orderBy: { createdAt: "asc" } }),
    access.perms.subusers ? prisma.subUser.findMany({ where: { serverId: id }, orderBy: { createdAt: "asc" } }) : Promise.resolve([]),
  ]);
  return (
    <div className="space-y-5">
      <div>
        <Link href={access.perms.staff && !access.perms.owner ? "/admin/servers" : "/dashboard"} className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-white">
          <ArrowLeft className="h-4 w-4" /> Back
        </Link>
        <h1 className="text-2xl font-black text-white">{server.name}</h1>
        <p className="text-sm text-zinc-400">
          {SOFTWARE_INFO[server.software].label} {server.version} · {server.ramGb} GB RAM · {server.node ? `${server.node.flag} ${server.node.name}` : "External"}
          {!access.perms.owner && <span className="ml-2 badge bg-accent/20 text-accent">{access.perms.staff ? "Staff view" : "Shared with you"}</span>}
        </p>
      </div>
      <ControlCenter
        server={{
          id: server.id,
          name: server.name,
          status: server.status,
          edition: server.edition,
          software: server.software,
          version: server.version,
          ramGb: server.ramGb,
          cpuCores: server.cpuCores,
          storageGb: server.storageGb,
          databases: server.databases,
          backupSlots: server.backupSlots,
          numericIp: server.numericIp,
          port: server.port,
          subdomain: server.subdomain,
          provisioner: server.provisioner,
          isExternal: server.isExternal,
          jvmPreset: server.jvmPreset,
          customJvmArgs: server.customJvmArgs,
          startupDirty: server.startupDirty,
          monthlyPrice: server.monthlyPrice,
          autoRenew: server.autoRenew,
          expiresAt: server.expiresAt?.toISOString() ?? null,
          suspendedReason: server.suspendedReason,
          nodeName: server.node?.name ?? null,
          nodeFlag: server.node?.flag ?? null,
          ownerEmail: server.owner.email,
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
          lastRunAt: t.lastRunAt?.toISOString() ?? null,
          lastResult: t.lastResult,
          nextRun: nextRun(t.cron, new Date(), scheduleOffset())?.toISOString() ?? null,
        }))}
        subUsers={subUsers.map((u) => ({ id: u.id, email: u.email, linked: !!u.userId, canConsole: u.canConsole, canFiles: u.canFiles, canPower: u.canPower, canBackups: u.canBackups, canSettings: u.canSettings }))}
        currency={settings.currency}
        domainSuffix={settings.domainSuffix}
        walletBalance={server.owner.walletBalance}
      />
    </div>
  );
}
