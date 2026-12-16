import "server-only";
import { deleteOffsite } from "./offsite";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Backup, Server } from "@prisma/client";
import { prisma } from "./prisma";
import { backupsRoot, hasLocalRoot, serverRoot } from "./paths";
import { craftyListBackups, craftyRestoreBackup, craftyTriggerBackup } from "./crafty";
import { ptero } from "./provisioner/pterodactyl";
import { powerServer } from "./servers";

const run = promisify(execFile);

async function freeSlot(server: Server) {
  const backups = await prisma.backup.findMany({ where: { serverId: server.id }, orderBy: { createdAt: "asc" } });
  if (backups.length < server.backupSlots) return;
  const victim = backups.find((b) => !b.locked);
  if (!victim) throw new Error(`All ${server.backupSlots} backup slots are locked. Unlock or delete a backup first.`);
  await deleteBackup(server, victim);
}

export const BACKUP_NAME_MAX = 64;
/** Trimmed and capped so a name can't bloat the UI or the database. */
export function cleanBackupName(name: string | undefined | null): string {
  return (name ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, BACKUP_NAME_MAX).trim();
}

export async function createBackup(server: Server, name?: string): Promise<Backup> {
  if (server.backupSlots < 1) throw new Error("This server has no backup slots. Upgrade your plan to enable backups.");
  await freeSlot(server);
  const count = await prisma.backup.count({ where: { serverId: server.id } });
  const backup = await prisma.backup.create({
    data: { serverId: server.id, name: cleanBackupName(name) || `Backup ${new Date().toISOString().slice(0, 16).replace("T", " ")}`, status: "CREATING", slot: count + 1 },
  });
  try {
    if (hasLocalRoot(server)) {
      const root = serverRoot(server);
      const dir = path.join(backupsRoot(), server.id);
      await fs.mkdir(dir, { recursive: true });
      await fs.mkdir(root, { recursive: true });
      const file = path.join(dir, `${backup.id}.tar.gz`);
      await run("tar", ["-czf", file, "-C", root, "."], { timeout: 30 * 60_000 });
      const st = await fs.stat(file);
      return prisma.backup.update({ where: { id: backup.id }, data: { status: "READY", path: file, sizeBytes: BigInt(st.size) } });
    }
    if (server.provisioner === "CRAFTY" && server.craftyId) {
      // No mounted servers dir: let Crafty create the archive itself and remember which one it is.
      const before = new Set((await craftyListBackups(server.craftyId).catch(() => [])).map((b) => b.id));
      await craftyTriggerBackup(server.craftyId);
      const after = await craftyListBackups(server.craftyId).catch(() => []);
      const created = after.find((b) => !before.has(b.id)) ?? after[after.length - 1];
      return prisma.backup.update({ where: { id: backup.id }, data: { status: "READY", remoteId: created?.id ?? `crafty-${Date.now()}`, sizeBytes: BigInt(created?.sizeBytes ?? 0) } });
    }
    if (server.provisioner === "PTERODACTYL" && server.pterodactylUuid) {
      const res = await ptero<{ attributes: { uuid: string; bytes: number } }>("client", `/servers/${server.pterodactylUuid}/backups`, {
        method: "POST",
        body: JSON.stringify({ name: backup.name }),
      });
      return prisma.backup.update({ where: { id: backup.id }, data: { status: "READY", remoteId: res.attributes.uuid, sizeBytes: BigInt(res.attributes.bytes ?? 0) } });
    }
    throw new Error("Backups are not available for externally managed servers");
  } catch (err) {
    await prisma.backup.update({ where: { id: backup.id }, data: { status: "FAILED" } });
    throw err;
  }
}

export async function deleteBackup(server: Server, backup: Backup) {
  if (backup.path) await fs.rm(backup.path, { force: true });
  void deleteOffsite(backup.offsiteKey);
  if (backup.remoteId && server.pterodactylUuid) {
    await ptero("client", `/servers/${server.pterodactylUuid}/backups/${backup.remoteId}`, { method: "DELETE" }).catch(() => undefined);
  }
  await prisma.backup.delete({ where: { id: backup.id } });
}

export async function restoreBackup(server: Server, backup: Backup) {
  if (backup.status !== "READY") throw new Error("Backup is not ready");
  await prisma.backup.update({ where: { id: backup.id }, data: { status: "RESTORING" } });
  try {
    if (hasLocalRoot(server) && (backup.path || !backup.remoteId)) {
      if (!backup.path) throw new Error("Backup archive missing");
      const wasRunning = server.status === "RUNNING" || server.status === "STARTING";
      if (wasRunning) await powerServer(server.id, "kill");
      const dir = serverRoot(server);
      await fs.mkdir(dir, { recursive: true });
      for (const entry of await fs.readdir(dir)) await fs.rm(path.join(dir, entry), { recursive: true, force: true });
      await run("tar", ["-xzf", backup.path, "-C", dir], { timeout: 30 * 60_000 });
      if (wasRunning) await powerServer(server.id, "start");
    } else if (server.provisioner === "CRAFTY" && server.craftyId && backup.remoteId) {
      await craftyRestoreBackup(server.craftyId, backup.remoteId);
    } else if (backup.remoteId && server.pterodactylUuid) {
      await ptero("client", `/servers/${server.pterodactylUuid}/backups/${backup.remoteId}/restore`, {
        method: "POST",
        body: JSON.stringify({ truncate: true }),
      });
    } else throw new Error("Restore is not available for this server");
  } finally {
    await prisma.backup.update({ where: { id: backup.id }, data: { status: "READY" } });
  }
}

export async function backupDownloadUrl(server: Server, backup: Backup): Promise<string | null> {
  if (backup.remoteId && server.pterodactylUuid) {
    const res = await ptero<{ attributes: { url: string } }>("client", `/servers/${server.pterodactylUuid}/backups/${backup.remoteId}/download`);
    return res.attributes.url;
  }
  return null;
}
