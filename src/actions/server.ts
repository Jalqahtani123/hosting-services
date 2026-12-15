"use server";

import { revalidatePath } from "next/cache";
import { logActivity } from "@/lib/activity";
import { z } from "zod";
import type { JvmPreset, Software } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertServerPerm, powerPermission } from "@/lib/access";
import { powerServer, subdomainAvailable } from "@/lib/servers";
import { fileStore, type FileEntry } from "@/lib/files";
import { parseProperties, updateProperties, DEFAULT_PROPERTIES } from "@/lib/properties";
import { createBackup, deleteBackup, restoreBackup } from "@/lib/backups";
import { isValidCron } from "@/lib/cron";
import { versionsFor, SOFTWARE_INFO } from "@/lib/minecraft";
import { InsufficientFundsError } from "@/lib/wallet";
import { renewFromWallet } from "@/lib/lifecycle";
import { audit } from "@/lib/audit";
import { BILLING_PERIOD_DAYS } from "@/lib/scheduler";
import { syncServerDns } from "@/lib/dns";
import { dnsToast } from "@/lib/dns-payload";
import { fail, ok, safe, type ActionResult } from "@/lib/action";
import type { PowerAction } from "@/lib/provisioner";

const path = (id: string) => `/dashboard/servers/${id}`;

/* ───────────── Power ───────────── */

export async function serverPower(serverId: string, action: PowerAction): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    if (!["start", "stop", "restart", "kill"].includes(action)) return fail("Unknown action");
    await assertServerPerm(serverId, user, powerPermission(action));
    const status = await powerServer(serverId, action);
    revalidatePath(path(serverId));
    await logActivity(serverId, user.id, "power." + action, undefined);
    return ok(undefined, `Server ${status.toLowerCase()}`);
  });
}

export async function renameServer(serverId: string, name: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    await assertServerPerm(serverId, user, "properties");
    const n = name.trim();
    if (n.length < 3 || n.length > 40) return fail("Name must be 3–40 characters");
    await prisma.server.update({ where: { id: serverId }, data: { name: n } });
    revalidatePath(path(serverId));
    await logActivity(serverId, user.id, "server.rename", name);
    return ok(undefined, "Renamed");
  });
}

/* ───────────── server.properties & startup ───────────── */

export async function readServerProperties(serverId: string): Promise<ActionResult<Record<string, string>>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "properties");
    const text = await fileStore(server).read("/server.properties").catch(() => DEFAULT_PROPERTIES);
    return ok(parseProperties(text));
  });
}

export async function saveServerProperties(serverId: string, updates: Record<string, string>): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "properties");
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(updates)) {
      if (!/^[a-z0-9.\-]+$/i.test(k)) return fail(`Invalid property key: ${k}`);
      if (["server-port", "rcon.password", "rcon.port", "enable-rcon", "query.port"].includes(k)) continue; // managed by the panel
      clean[k] = String(v).replace(/[\r\n]/g, " ");
    }
    const store = fileStore(server);
    const text = await store.read("/server.properties").catch(() => DEFAULT_PROPERTIES);
    await store.write("/server.properties", updateProperties(text, clean));
    await logActivity(serverId, user.id, "properties.save", Object.keys(updates).join(", "));
    return ok(undefined, "server.properties saved — restart to apply");
  });
}

const startupSchema = z.object({
  jvmPreset: z.enum(["NONE", "AIKAR", "ZGC"]),
  customJvmArgs: z
    .string()
    .max(500)
    .refine((v) => !/[;&|`$<>]/.test(v), "JVM arguments contain forbidden characters")
    .optional(),
  version: z.string().optional(),
  software: z.string().optional(),
});

export async function saveStartup(serverId: string, input: z.input<typeof startupSchema>): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "properties");
    const parsed = startupSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const data = parsed.data;
    const software = (data.software ?? server.software) as Software;
    if (!(software in SOFTWARE_INFO) || SOFTWARE_INFO[software].edition !== server.edition) return fail("Invalid software for this edition");
    const version = data.version ?? server.version;
    if (!versionsFor(software).includes(version) && !server.isExternal) return fail("Unsupported version");
    await prisma.server.update({
      where: { id: serverId },
      data: { jvmPreset: data.jvmPreset as JvmPreset, customJvmArgs: data.customJvmArgs?.trim() || null, software, version, startupDirty: true },
    });
    revalidatePath(path(serverId));
    await logActivity(serverId, user.id, "startup.save", undefined);
    return ok(undefined, "Startup saved — applied on next start/restart");
  });
}

/* ───────────── Files ───────────── */

export async function listFiles(serverId: string, dir: string): Promise<ActionResult<FileEntry[]>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    return ok(await fileStore(server).list(dir));
  });
}

export async function readFile(serverId: string, file: string): Promise<ActionResult<string>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    return ok(await fileStore(server).read(file));
  });
}

export async function writeFile(serverId: string, file: string, content: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    await fileStore(server).write(file, content);
    await logActivity(serverId, user.id, "file.write", file);
    return ok(undefined, "File saved");
  });
}

export async function createFolder(serverId: string, dir: string, name: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    await fileStore(server).mkdir(dir, name);
    await logActivity(serverId, user.id, "file.mkdir", `${dir}/${name}`.replace(/\/+/g, "/"));
    return ok(undefined, "Folder created");
  });
}

export async function deleteFiles(serverId: string, paths: string[]): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    await fileStore(server).remove(paths);
    await logActivity(serverId, user.id, "file.delete", paths.join(", "));
    return ok(undefined, `Deleted ${paths.length} item(s)`);
  });
}

export async function renameFile(serverId: string, from: string, to: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    await fileStore(server).rename(from, to);
    await logActivity(serverId, user.id, "file.rename", `${from} → ${to}`);
    return ok(undefined, "Moved");
  });
}

/* ───────────── Backups ───────────── */

export async function backupCreate(serverId: string, name?: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "backups");
    await createBackup(server, name);
    revalidatePath(path(serverId));
    await logActivity(serverId, user.id, "backup.create", name);
    return ok(undefined, "Backup created");
  });
}

async function ownedBackup(serverId: string, backupId: string) {
  const backup = await prisma.backup.findFirst({ where: { id: backupId, serverId } });
  if (!backup) throw new Error("Backup not found");
  return backup;
}

export async function backupDelete(serverId: string, backupId: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "backups");
    const backup = await ownedBackup(serverId, backupId);
    if (backup.locked) return fail("Unlock the backup before deleting it");
    await deleteBackup(server, backup);
    revalidatePath(path(serverId));
    await logActivity(serverId, user.id, "backup.delete", backup.name);
    return ok(undefined, "Backup deleted");
  });
}

export async function backupToggleLock(serverId: string, backupId: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    await assertServerPerm(serverId, user, "backups");
    const backup = await ownedBackup(serverId, backupId);
    await prisma.backup.update({ where: { id: backupId }, data: { locked: !backup.locked } });
    revalidatePath(path(serverId));
    return ok(undefined, backup.locked ? "Backup unlocked" : "Backup locked");
  });
}

export async function backupRestore(serverId: string, backupId: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "backups");
    const backup = await ownedBackup(serverId, backupId);
    await restoreBackup(server, backup);
    revalidatePath(path(serverId));
    await logActivity(serverId, user.id, "backup.restore", backup.name);
    return ok(undefined, `Restored “${backup.name}”`);
  });
}

/* ───────────── Scheduled tasks ───────────── */

const taskSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(60),
  cron: z.string().refine(isValidCron, "Invalid cron expression (use 5 fields: min hour day month weekday)"),
  action: z.enum(["RESTART", "START", "STOP", "COMMAND", "BACKUP"]),
  payload: z.string().max(2000).optional(),
  enabled: z.boolean().default(true),
});

export async function saveTask(serverId: string, input: z.input<typeof taskSchema>): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    await assertServerPerm(serverId, user, "schedules");
    const parsed = taskSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const { id, ...data } = parsed.data;
    if (data.action === "COMMAND" && !data.payload?.trim()) return fail("Enter at least one command");
    if (id) {
      const existing = await prisma.scheduledTask.findFirst({ where: { id, serverId } });
      if (!existing) return fail("Task not found");
      await prisma.scheduledTask.update({ where: { id }, data });
    } else {
      const count = await prisma.scheduledTask.count({ where: { serverId } });
      if (count >= 20) return fail("Maximum of 20 scheduled tasks per server");
      await prisma.scheduledTask.create({ data: { ...data, serverId } });
    }
    revalidatePath(path(serverId));
    await logActivity(serverId, user.id, "schedule.save", `${data.name}: ${data.cron}`);
    return ok(undefined, "Schedule saved");
  });
}

export async function deleteTask(serverId: string, taskId: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    await assertServerPerm(serverId, user, "schedules");
    await prisma.scheduledTask.deleteMany({ where: { serverId, OR: [{ id: taskId }, { parentId: taskId }] } });
    revalidatePath(path(serverId));
    await logActivity(serverId, user.id, "schedule.delete", undefined);
    return ok(undefined, "Schedule deleted");
  });
}

/* ───────────── Sub-users ───────────── */

const subUserSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  canConsole: z.boolean(),
  canFiles: z.boolean(),
  canPower: z.boolean(),
  canBackups: z.boolean(),
  canSettings: z.boolean(),
});

export async function saveSubUser(serverId: string, input: z.input<typeof subUserSchema>): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "subusers");
    const parsed = subUserSchema.safeParse(input);
    if (!parsed.success) return fail("Enter a valid email address");
    const d = parsed.data;
    const owner = await prisma.user.findUnique({ where: { id: server.ownerId } });
    if (owner?.email === d.email) return fail("The owner already has full access");
    const linked = await prisma.user.findUnique({ where: { email: d.email } });
    await prisma.subUser.upsert({
      where: { serverId_email: { serverId, email: d.email } },
      update: { ...d, userId: linked?.id ?? null },
      create: { ...d, serverId, userId: linked?.id ?? null },
    });
    revalidatePath(path(serverId));
    await logActivity(serverId, user.id, "subuser.save", d.email);
    return ok(undefined, linked ? "Access granted" : "Invite saved — access activates when they register with this email");
  });
}

export async function removeSubUser(serverId: string, subUserId: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    await assertServerPerm(serverId, user, "subusers");
    await prisma.subUser.deleteMany({ where: { id: subUserId, serverId } });
    revalidatePath(path(serverId));
    await logActivity(serverId, user.id, "subuser.remove", undefined);
    return ok(undefined, "Access removed");
  });
}

/* ───────────── Billing ───────────── */

export async function renewServer(serverId: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "billing");
    if (server.isExternal || server.monthlyPrice <= 0) return fail("This server has no billing period");
    try {
      await renewFromWallet(server, user.id);
    } catch (err) {
      if (err instanceof InsufficientFundsError) return fail("Insufficient balance — open a Top-Up ticket to add funds.");
      throw err;
    }
    await audit(user.id, "server.renew", { type: "server", id: serverId }, { amount: server.monthlyPrice });
    revalidatePath(path(serverId));
    await logActivity(serverId, user.id, "billing.renew", undefined);
    return ok(undefined, server.billingState === "GRACE_PERIOD" ? "Renewed — your server is active again. Press Start!" : `Renewed for ${BILLING_PERIOD_DAYS} days`);
  });
}

export async function setAutoRenew(serverId: string, autoRenew: boolean): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    await assertServerPerm(serverId, user, "billing");
    await prisma.server.update({ where: { id: serverId }, data: { autoRenew } });
    revalidatePath(path(serverId));
    await logActivity(serverId, user.id, "billing.autorenew", autoRenew ? "on" : "off");
    return ok(undefined, autoRenew ? "Auto-renew enabled" : "Auto-renew disabled");
  });
}

export async function changeSubdomain(serverId: string, subdomain: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server, perms } = await assertServerPerm(serverId, user, "settings");
    if (perms.staff && user.role !== "ADMIN") return fail("Only the owner or an admin can change the subdomain");
    if (!server.subdomain) return fail("This server has no subdomain add-on");
    const name = subdomain.trim().toLowerCase();
    const avail = await subdomainAvailable(name, serverId);
    if (!avail.available) return fail(avail.reason ?? "Unavailable");
    await prisma.server.update({ where: { id: serverId }, data: { subdomain: name } });
    const dns = await syncServerDns(serverId);
    revalidatePath(path(serverId));
    await logActivity(serverId, user.id, "server.subdomain", subdomain);
    return ok(undefined, dnsToast(dns.status, "Subdomain", dns.error));
  });
}
