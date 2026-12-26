import "server-only";
import type { Server } from "@prisma/client";
import { prisma } from "./prisma";
import { serversRoot } from "./paths";
import { serverFolderName } from "./server-paths";
import { moveFolderToArchive } from "./server-archive";
import { craftyConfigured, deleteCraftyServer } from "./crafty";
import { removeServerDns } from "./dns";
import { clearTelemetryHistory } from "./telemetry-history";
import { getProvisioner, usesLocalFiles, type ServerWithNode } from "./provisioner";

export type RemovalReport = { serverId: string; name: string; deleted: boolean; errors: string[]; /** Where the data folder was parked (null when the server had none). */ archivedPath: string | null };

/** Crafty answers 404 when the server is already gone — that counts as success. */
export function isNotFoundError(err: unknown): boolean {
  const m = err instanceof Error ? err.message : String(err);
  return /\b404\b|not found|does not exist/i.test(m);
}

/**
 * The ONE place account deletion (and ghost-server deletion) removes a server's runtime, DNS, files and rows.
 * Local data is never destroyed here: the folder is MOVED to <SERVERS_DATA_DIR>/_archived/<folder>_<date>/ so an admin can
 * recover a mistaken deletion (or purge it for good from the admin panel).
 *
 * Order: runtime (Crafty when it has a crafty id, otherwise the node's provisioner; skipped when absent) → archive the local
 * folder → Cloudflare A + SRV → hard-delete the Server row. The row's deletion frees its port and bedrock port
 * (ports are columns of the row), and child rows cascade (backups, tasks, sub-users, crashes, activity); wallet
 * transactions and tickets only lose their server reference (SetNull).
 * Remote failures are collected, never thrown, so the caller can finish its own work and report them.
 */
export async function removeServerForDeletion(server: Server): Promise<RemovalReport> {
  const errors: string[] = [];
  let archivedPath: string | null = null;

  try {
    if (server.craftyId) {
      if (!craftyConfigured()) throw new Error("Crafty Controller is not configured, remove the Crafty server by hand");
      try {
        await deleteCraftyServer(server.craftyId);
      } catch (err) {
        if (!isNotFoundError(err)) throw err;
      }
    } else if (server.containerId || server.pterodactylId) {
      const full = (await prisma.server.findUnique({ where: { id: server.id }, include: { node: true, preset: true } })) as ServerWithNode | null;
      if (full) await getProvisioner(full.provisioner).destroy(full);
    }
  } catch (err) {
    errors.push(`runtime: ${err instanceof Error ? err.message : "failed"}`);
  }

  try {
    if (usesLocalFiles(server.provisioner)) archivedPath = await moveFolderToArchive(serversRoot(), serverFolderName(server));
  } catch (err) {
    errors.push(`files: ${err instanceof Error ? err.message : "failed"}`);
  }

  // removeServerDns logs and swallows its own failures; anything it does throw is reported.
  try {
    await removeServerDns(server);
  } catch (err) {
    errors.push(`dns: ${err instanceof Error ? err.message : "failed"}`);
  }

  try {
    clearTelemetryHistory(server.id);
    await prisma.server.delete({ where: { id: server.id } });
    return { serverId: server.id, name: server.name, deleted: true, errors, archivedPath };
  } catch (err) {
    errors.push(`record: ${err instanceof Error ? err.message : "failed"}`);
    return { serverId: server.id, name: server.name, deleted: false, errors, archivedPath };
  }
}
