import "server-only";
import fs from "node:fs/promises";
import type { Server } from "@prisma/client";
import { prisma } from "./prisma";
import { serverDir } from "./paths";
import { craftyConfigured, deleteCraftyServer } from "./crafty";
import { removeServerDns } from "./dns";
import { getProvisioner, usesLocalFiles, type ServerWithNode } from "./provisioner";

export type RemovalReport = { serverId: string; name: string; deleted: boolean; errors: string[] };

/** Crafty answers 404 when the server is already gone — that counts as success. */
export function isNotFoundError(err: unknown): boolean {
  const m = err instanceof Error ? err.message : String(err);
  return /\b404\b|not found|does not exist/i.test(m);
}

/**
 * The ONE place account deletion (and ghost-server deletion) removes a server's runtime, DNS, files and rows.
 * A later "archive & delete" slice swaps this for archive-aware logic without touching the callers.
 *
 * Order: runtime (Crafty when it has a crafty id, otherwise the node's provisioner; skipped when absent) → local
 * files → Cloudflare A + SRV → hard-delete the Server row. The row's deletion frees its port and bedrock port
 * (ports are columns of the row), and child rows cascade (backups, tasks, sub-users, crashes, activity); wallet
 * transactions and tickets only lose their server reference (SetNull).
 * Remote failures are collected, never thrown, so the caller can finish its own work and report them.
 */
export async function removeServerForDeletion(server: Server): Promise<RemovalReport> {
  const errors: string[] = [];

  try {
    if (server.craftyId) {
      if (!craftyConfigured()) throw new Error("Crafty Controller is not configured — remove the Crafty server by hand");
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
    if (usesLocalFiles(server.provisioner)) await fs.rm(serverDir(server.id), { recursive: true, force: true });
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
    await prisma.server.delete({ where: { id: server.id } });
    return { serverId: server.id, name: server.name, deleted: true, errors };
  } catch (err) {
    errors.push(`record: ${err instanceof Error ? err.message : "failed"}`);
    return { serverId: server.id, name: server.name, deleted: false, errors };
  }
}
