import "server-only";
import { prisma } from "./prisma";

import { clearTelemetryHistory } from "./telemetry-history";
import { serversRoot } from "./paths";
import { serverFolderName } from "./server-paths";
import { PAYMENT_OVERDUE_REASON, moveFolderToArchive, planRestoreBilling, purgeArchivedFolder, restoreFolderFromArchive, type RestoreBillingChoice } from "./server-archive";
import { allocatePorts, loadServer, powerServer, provisionServer, suspendServer } from "./servers";
import { getProvisioner, usesLocalFiles } from "./provisioner";
import { markDnsPending, removeServerDns, syncDnsBounded } from "./dns";
import { liveUsedPorts } from "./port-scan";
import { getSettings } from "./settings";
import { Prisma } from "@prisma/client";

export type ArchiveResult = { archivedPath: string | null; warnings: string[] };

/**
 * Admin "Archive & Delete": stop + remove the runtime, remove the Cloudflare records, MOVE the data folder to
 * _archived/<folder>_<date>/ and park the row as ARCHIVED (owner and slug stay reserved, ports / subdomain are released).
 * Rows without a folder (external / unlinked) skip the move.
 */
export async function archiveServer(serverId: string): Promise<ArchiveResult> {
  const server = await loadServer(serverId);
  if (server.status === "ARCHIVED" || server.status === "TERMINATED") throw new Error("This server is already archived or terminated");
  if (server.status === "INSTALLING") throw new Error("This server is still installing, wait for it to finish first");
  if (server.craftyId) throw new Error("This server is linked to the owner network, use “Delete record” instead of archiving it");
  const warnings: string[] = [];

  if (server.containerId || server.pterodactylId || server.provisioner === "DOCKER") {
    try {
      await getProvisioner(server.provisioner).destroy(server);
    } catch (err) {
      throw new Error(`Could not stop and remove the runtime: ${err instanceof Error ? err.message : "failed"}`);
    }
  }

  let archivedPath: string | null = null;
  if (usesLocalFiles(server.provisioner)) {
    try {
      archivedPath = await moveFolderToArchive(serversRoot(), serverFolderName(server));
    } catch (err) {
      await prisma.server.update({ where: { id: serverId }, data: { status: "STOPPED", containerId: null, desiredRunning: false } });
      throw new Error(`The data folder could not be moved (the container was removed; Reinstall recreates it): ${err instanceof Error ? err.message : "failed"}`);
    }
  }

  await removeServerDns(server).catch((err) => warnings.push(`dns: ${err instanceof Error ? err.message : "failed"}`));
  clearTelemetryHistory(serverId);

  await prisma.server.update({
    where: { id: serverId },
    data: {
      status: "ARCHIVED",
      desiredRunning: false,
      archivedAt: new Date(),
      archivedPath,
      archivedSubdomain: server.subdomain,
      subdomain: null,
      port: null,
      bedrockPort: null,
      containerId: null,
      groupId: null,
      dnsARecordId: null,
      dnsSrvRecordId: null,
      dnsStatus: null,
      dnsError: null,
    },
  });
  clearTelemetryHistory(serverId);
  return { archivedPath, warnings };
}

export type RestoreOptions = { start: boolean; billing: RestoreBillingChoice };
export type RestoreResult = { warnings: string[]; subdomain: string | null; port: number | null };

/** Admin "Restore Archived Server": folder back to its permanent name, fresh ports, container recreated, DNS re-synced. */
export async function restoreServer(serverId: string, opts: RestoreOptions): Promise<RestoreResult> {
  const server = await prisma.server.findUniqueOrThrow({ where: { id: serverId } });
  if (server.status !== "ARCHIVED") throw new Error("Only archived servers can be restored");
  if (!server.nodeId) throw new Error("This server has no node to restore onto");
  const warnings: string[] = [];

  if (server.archivedPath && usesLocalFiles(server.provisioner)) {
    await restoreFolderFromArchive(serversRoot(), server.archivedPath, serverFolderName(server));
  }

  let ports: { port: number; bedrockPort: number };
  try {
    const liveUsed = await liveUsedPorts().catch(() => ({ tcp: [] as number[], udp: [] as number[] }));
    ports = await prisma.$transaction((tx) => allocatePorts(tx, server.nodeId!, undefined, liveUsed), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (err) {
    if (server.archivedPath && usesLocalFiles(server.provisioner)) {
      // put the folder back so the archive stays intact
      await moveFolderToArchive(serversRoot(), serverFolderName(server)).then(async (p) => {
        if (p && p !== server.archivedPath) await prisma.server.update({ where: { id: serverId }, data: { archivedPath: p } });
      });
    }
    throw err;
  }

  let subdomain: string | null = server.archivedSubdomain;
  if (subdomain && (await prisma.server.findFirst({ where: { subdomain, id: { not: serverId } }, select: { id: true } }))) {
    warnings.push(`The subdomain “${subdomain}” was taken by another server while this one was archived, so it was restored without one.`);
    subdomain = null;
  }

  const settings = await getSettings();
  const plan = planRestoreBilling(server, opts.billing, new Date(), settings.gracePeriodDays);
  if (plan.warning) warnings.push(plan.warning);

  await prisma.server.update({
    where: { id: serverId },
    data: {
      status: "INSTALLING",
      port: ports.port,
      bedrockPort: ports.bedrockPort,
      subdomain,
      archivedAt: null,
      archivedPath: null,
      archivedSubdomain: null,
      billingState: plan.billingState,
      graceEndsAt: plan.graceEndsAt,
      graceNotifiedAt: null,
      containerId: null,
    },
  });

  // Recreate the container from the stored spec (also rewrites server.properties values the panel owns).
  await provisionServer(serverId, { start: false });
  if (subdomain) {
    await markDnsPending(serverId);
    await syncDnsBounded(serverId);
  }
  if (plan.suspend) await suspendServer(serverId, plan.suspendReason ?? PAYMENT_OVERDUE_REASON);
  else if (opts.start) await powerServer(serverId, "start");
  return { warnings, subdomain, port: ports.port };
}

/** Admin "Purge Permanently": removes the archived folder (path-verified) and deletes the row with its dependants. */
export async function purgeArchivedServer(serverId: string): Promise<{ folderRemoved: boolean }> {
  const server = await prisma.server.findUniqueOrThrow({ where: { id: serverId } });
  if (server.status !== "ARCHIVED") throw new Error("Only archived servers can be purged");
  let folderRemoved = false;
  if (server.archivedPath) folderRemoved = await purgeArchivedFolder(serversRoot(), server.archivedPath);
  clearTelemetryHistory(serverId);
  await prisma.server.delete({ where: { id: serverId } });
  return { folderRemoved };
}
