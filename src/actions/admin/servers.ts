"use server";

import { sellableLimit } from "@/lib/capacity-math";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ProvisionerKind, Software } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { assertServerUpdateAllowed } from "@/lib/server-immutable";
import { canDeleteServerRecord } from "@/lib/server-record";
import { removeServerForDeletion } from "@/lib/server-removal";
import { assertServerInScope } from "@/lib/staff-scope";
import { audit } from "@/lib/audit";
import { ownerPortConflict } from "@/lib/ports";
import { allocatePorts, loadServer, powerServer, provisionServer, suspendServer, terminateServer, unsuspendServer, validateSubdomain } from "@/lib/servers";
import { syncServerDns } from "@/lib/dns";
import { getProvisioner, type PowerAction } from "@/lib/provisioner";
import { parseCsv } from "@/lib/csv";
import { notifyWaitlist } from "@/lib/lifecycle";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { TRIAL_UNSUSPEND_EXTENSION_DAYS } from "@/lib/trial";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

function refresh() {
  revalidatePath("/admin/servers");
  revalidatePath("/admin");
}

export async function adminPower(serverId: string, action: PowerAction): Promise<ActionResult> {
  return safe(async () => {
    if (!["start", "stop", "restart", "kill"].includes(action)) return fail("Unknown action");
    const { user } = await requirePermission(action === "kill" ? "canKillServer" : "canPowerServers");
    assertServerInScope(user, serverId);
    const status = await powerServer(serverId, action);
    refresh();
    return ok(undefined, `Server ${status.toLowerCase()}`);
  });
}

export async function reassignServer(serverId: string, newOwnerId: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const [server, owner] = await Promise.all([
      prisma.server.findUniqueOrThrow({ where: { id: serverId }, include: { owner: true } }),
      prisma.user.findUnique({ where: { id: newOwnerId } }),
    ]);
    if (!owner) return fail("User not found");
    if (server.ownerId === owner.id) return ok();
    await prisma.server.update({ where: { id: serverId }, data: { ownerId: owner.id, groupId: null } });
    await audit(admin.id, "server.reassign", { type: "server", id: serverId }, { server: server.name, from: server.owner.email, to: owner.email });
    refresh();
    return ok(undefined, `${server.name} → ${owner.name ?? owner.email}`);
  });
}

/** Moves a server record to another node: new port allocation, provisioner switch, runtime rebuilt on next start. */
export async function migrateServer(serverId: string, nodeId: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const server = await loadServer(serverId);
    if (server.nodeId === nodeId) return ok();
    const node = await prisma.node.findUnique({ where: { id: nodeId } });
    if (!node) return fail("Node not found");
    if (server.countsTowardPool && server.status !== "TERMINATED" && server.status !== "ARCHIVED") {
      const onNode = await prisma.server.findMany({ where: { nodeId, countsTowardPool: true, status: { notIn: ["TERMINATED", "ARCHIVED"] } }, select: { ramGb: true } });
      if (onNode.length + 1 > sellableLimit(node.maxSlots)) return fail(`${node.name} has no free slots`);
      if (onNode.reduce((s, x) => s + x.ramGb, 0) + server.ramGb > node.maxRamGb) return fail(`${node.name} does not have ${server.ramGb} GB RAM free`);
    }
    const wasRunning = server.status === "RUNNING" || server.status === "STARTING";
    if (wasRunning) await getProvisioner(server.provisioner).power(server, "stop").catch(() => undefined);
    if (server.provisioner !== node.provisioner) await getProvisioner(server.provisioner).destroy(server).catch(() => undefined);
    const { port, bedrockPort } = await allocatePorts(prisma, nodeId, server.port ?? undefined);
    await prisma.server.update({
      where: { id: serverId },
      data: {
        nodeId,
        numericIp: node.publicIp,
        port,
        bedrockPort,
        provisioner: server.isExternal ? server.provisioner : node.provisioner,
        startupDirty: true,
        status: server.status === "SUSPENDED" ? "SUSPENDED" : "STOPPED",
        ...(server.provisioner !== node.provisioner ? { containerId: null, pterodactylId: null, pterodactylUuid: null } : {}),
      },
    });
    if (server.provisioner !== node.provisioner && !server.isExternal) {
      void provisionServer(serverId, { start: wasRunning }).catch(() => undefined);
    }
    if (server.subdomain) await syncServerDns(serverId);
    await audit(admin.id, "server.migrate", { type: "server", id: serverId }, { server: server.name, from: server.node?.name ?? null, to: node.name });
    refresh();
    return ok(undefined, `${server.name} migrated to ${node.name}`);
  });
}

export async function adminSuspend(serverId: string, reason: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    await suspendServer(serverId, reason.trim() || "Suspended by staff");
    await audit(admin.id, "server.suspend", { type: "server", id: serverId }, { reason });
    refresh();
    return ok(undefined, "Server suspended");
  });
}

export async function adminUnsuspend(serverId: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const server = await prisma.server.findUniqueOrThrow({ where: { id: serverId }, select: { isTrial: true, trialEndsAt: true } });
    const now = new Date();
    // An expired trial that is simply unsuspended would be suspended again on the next lifecycle tick: give it more time first.
    const extendTo = server.isTrial && server.trialEndsAt && server.trialEndsAt <= now ? new Date(now.getTime() + TRIAL_UNSUSPEND_EXTENSION_DAYS * 86_400_000) : null;
    // The new trial end is written while the server is still suspended, so no lifecycle tick can re-suspend it in between.
    // Lifting a suspension also ends an unpaid grace period (e.g. paid in cash).
    await prisma.server.update({ where: { id: serverId }, data: { billingState: "ACTIVE", graceEndsAt: null, graceNotifiedAt: null, ...(extendTo ? { trialEndsAt: extendTo } : {}) } });
    await unsuspendServer(serverId);
    await audit(admin.id, "server.unsuspend", { type: "server", id: serverId }, extendTo ? { trialEndsAt: extendTo.toISOString() } : undefined);
    refresh();
    return ok(undefined, extendTo ? `Server unsuspended. Its free trial had ended, so the trial was extended by ${TRIAL_UNSUSPEND_EXTENSION_DAYS} days.` : "Server unsuspended");
  });
}

export async function adminTerminate(serverId: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const server = await prisma.server.findUniqueOrThrow({ where: { id: serverId } });
    await terminateServer(serverId);
    await audit(admin.id, "server.terminate", { type: "server", id: serverId }, { name: server.name });
    await notifyWaitlist();
    refresh();
    return ok(undefined, "Server terminated and resources released");
  });
}

/**
 * Hard-deletes the panel record of an EXTERNAL / ghost / unlinked (or already terminated) server: removes the Crafty
 * server when it has a crafty id (a 404 counts as gone), the Cloudflare A + SRV records, frees its ports (the row
 * owns them), deletes the row with its dependent rows, writes the audit entry. Live customer servers are refused.
 */
export async function adminDeleteServerRecordAction(serverId: string, confirmName: string): Promise<ActionResult<{ remoteFailures: string[] }>> {
  return safe(async () => {
    const admin = await requireAdmin();
    const server = await prisma.server.findUnique({ where: { id: serverId } });
    if (!server) return fail("Server not found");
    if (confirmName.trim() !== server.name) return fail("Type the server's name exactly to confirm");
    const verdict = canDeleteServerRecord(server);
    if (!verdict.ok) return fail(verdict.reason);
    const report = await removeServerForDeletion(server);
    await audit(admin.id, "ADMIN_DELETED_SERVER_RECORD", { type: "server", id: serverId }, {
      name: server.name,
      ownerId: server.ownerId,
      provisioner: server.provisioner,
      external: server.isExternal,
      craftyId: server.craftyId,
      subdomain: server.subdomain,
      port: server.port,
      recordDeleted: report.deleted,
      remoteFailures: report.errors,
    });
    await notifyWaitlist();
    refresh();
    revalidatePath("/admin/crafty");
    if (!report.deleted) return fail(`The record could not be deleted: ${report.errors.join("; ")}`);
    return ok({ remoteFailures: report.errors }, report.errors.length ? `Record deleted, but remote cleanup failed: ${report.errors.join("; ").slice(0, 200)}` : "Server record deleted. DNS and ports released");
  });
}

export async function adminReinstall(serverId: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    await provisionServer(serverId, { start: false });
    await audit(admin.id, "server.update", { type: "server", id: serverId }, { reinstalled: true });
    refresh();
    return ok(undefined, "Server reinstalled");
  });
}

const editSchema = z.object({
  ramGb: z.number().int().min(1).max(512),
  cpuCores: z.number().int().min(1).max(64),
  storageGb: z.number().int().min(1).max(10_000),
  backupSlots: z.number().int().min(0).max(100),
  monthlyPrice: z.number().int().min(0),
  countsTowardPool: z.boolean(),
  numericIp: z.string().trim().max(64).nullable(),
  port: z.number().int().min(1).max(65535).nullable(),
  subdomain: z.string().trim().toLowerCase().max(32).nullable(),
  expiresAt: z.string().nullable(),
});

export async function adminEditServer(serverId: string, input: z.input<typeof editSchema>): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = editSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const d = parsed.data;
    assertServerUpdateAllowed(d);
    if (d.subdomain) {
      const err = validateSubdomain(d.subdomain, 32);
      if (err) return fail(err);
    }
    const before = await prisma.server.findUniqueOrThrow({ where: { id: serverId }, include: { owner: { select: { role: true } } } });
    const portProblem = ownerPortConflict(d.port, before.owner.role !== "USER");
    if (portProblem && d.port !== before.port) return fail(portProblem);
    await prisma.server.update({
      where: { id: serverId },
      data: {
        ...d,
        subdomain: d.subdomain || null,
        expiresAt: d.expiresAt ? new Date(d.expiresAt) : null,
        startupDirty: before.ramGb !== d.ramGb || before.cpuCores !== d.cpuCores || before.storageGb !== d.storageGb ? true : before.startupDirty,
      },
    });
    if (before.subdomain !== (d.subdomain || null) || before.numericIp !== d.numericIp || before.port !== d.port) await syncServerDns(serverId);
    await audit(admin.id, "server.update", { type: "server", id: serverId }, { before: { ramGb: before.ramGb, monthlyPrice: before.monthlyPrice }, after: d });
    refresh();
    return ok(undefined, "Server updated");
  });
}

/* ───────────── Import existing servers ───────────── */

const importSchema = z.object({
  name: z.string().trim().min(1).max(60),
  numericIp: z.string().trim().min(1, "IP is required").max(64),
  port: z.coerce.number().int().min(1).max(65535),
  subdomain: z.string().trim().toLowerCase().max(32).optional().nullable(),
  ramGb: z.coerce.number().int().min(1).max(512),
  cpuCores: z.coerce.number().int().min(1).max(64).default(2),
  storageGb: z.coerce.number().int().min(1).max(10_000).default(20),
  software: z.string().transform((v) => v.toUpperCase()).refine((v) => v in SOFTWARE_INFO, "Unknown software"),
  version: z.string().trim().min(1).max(20),
  nodeId: z.string().optional().nullable(),
  containerId: z.string().trim().max(128).optional().nullable(),
  pterodactylId: z.string().trim().max(64).optional().nullable(),
  pterodactylUuid: z.string().trim().max(64).optional().nullable(),
  ownerId: z.string().optional().nullable(),
  ownerEmail: z.string().trim().toLowerCase().optional().nullable(),
  countsTowardPool: z.union([z.boolean(), z.string()]).transform((v) => v === true || v === "true" || v === "1" || v === "yes").default(false),
  monthlyPrice: z.coerce.number().min(0).default(0),
});

export type ImportInput = z.input<typeof importSchema>;

async function importOne(adminId: string, input: ImportInput): Promise<string> {
  const parsed = importSchema.safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const d = parsed.data;
  const owner = d.ownerId
    ? await prisma.user.findUnique({ where: { id: d.ownerId } })
    : d.ownerEmail
      ? await prisma.user.findUnique({ where: { email: d.ownerEmail } })
      : null;
  if (!owner) throw new Error(`Owner not found (${d.ownerEmail ?? d.ownerId ?? "none given"})`);
  if (d.subdomain) {
    const err = validateSubdomain(d.subdomain, 32);
    if (err) throw new Error(`Subdomain: ${err}`);
    if (await prisma.server.findUnique({ where: { subdomain: d.subdomain } })) throw new Error(`Subdomain ${d.subdomain} is already taken`);
  }
  const portProblem = ownerPortConflict(d.port, owner.role !== "USER");
  if (portProblem) throw new Error(portProblem);
  if (d.nodeId) {
    if (!(await prisma.node.findUnique({ where: { id: d.nodeId } }))) throw new Error("Node not found");
    const clash = await prisma.server.findFirst({ where: { nodeId: d.nodeId, port: d.port }, select: { name: true } });
    if (clash) throw new Error(`Port ${d.port} on that node is already used by ${clash.name}`);
  }
  const provisioner: ProvisionerKind = d.containerId ? "DOCKER" : d.pterodactylUuid ? "PTERODACTYL" : "EXTERNAL";
  const software = d.software as Software;
  const server = await prisma.server.create({
    data: {
      name: d.name,
      ownerId: owner.id,
      nodeId: d.nodeId || null,
      status: provisioner === "EXTERNAL" ? "RUNNING" : "STOPPED",
      edition: SOFTWARE_INFO[software].edition,
      software,
      version: d.version,
      ramGb: d.ramGb,
      cpuCores: d.cpuCores,
      storageGb: d.storageGb,
      numericIp: d.numericIp,
      port: d.port,
      subdomain: d.subdomain || null,
      provisioner,
      containerId: d.containerId || null,
      pterodactylId: d.pterodactylId || null,
      pterodactylUuid: d.pterodactylUuid || null,
      isExternal: true,
      countsTowardPool: d.countsTowardPool,
      monthlyPrice: Math.round(d.monthlyPrice * 100),
      expiresAt: d.monthlyPrice > 0 ? new Date(Date.now() + 30 * 86_400_000) : null,
    },
  });
  if (server.subdomain) await syncServerDns(server.id);
  await audit(adminId, "server.import", { type: "server", id: server.id }, { name: d.name, owner: owner.email, provisioner, countsTowardPool: d.countsTowardPool });
  return server.id;
}

export async function importServer(input: ImportInput): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    try {
      await importOne(admin.id, input);
    } catch (err) {
      return fail(err instanceof Error ? err.message : "Import failed");
    }
    refresh();
    return ok(undefined, "Server imported");
  });
}

export async function bulkImportServers(text: string, format: "json" | "csv"): Promise<ActionResult<{ results: { row: number; name: string; ok: boolean; error?: string }[] }>> {
  return safe(async () => {
    const admin = await requireAdmin();
    let rows: Record<string, unknown>[];
    try {
      rows = format === "json" ? (JSON.parse(text) as Record<string, unknown>[]) : parseCsv(text);
    } catch {
      return fail("Could not parse the input, check the format");
    }
    if (!Array.isArray(rows) || rows.length === 0) return fail("No rows found");
    if (rows.length > 500) return fail("Import at most 500 servers at a time");
    const results = [];
    for (const [i, row] of rows.entries()) {
      const clean = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v === "" ? null : v])) as ImportInput;
      try {
        await importOne(admin.id, clean);
        results.push({ row: i + 1, name: String(row.name ?? ""), ok: true });
      } catch (err) {
        results.push({ row: i + 1, name: String(row.name ?? ""), ok: false, error: err instanceof Error ? err.message : "failed" });
      }
    }
    refresh();
    const okCount = results.filter((r) => r.ok).length;
    return ok({ results }, `Imported ${okCount} of ${results.length} servers`);
  });
}

/** Internal servers: hidden from the storefront and never counted as a customer hosting spot (ADMIN only). */
export async function setStaffOnly(serverId: string, staffOnly: boolean): Promise<ActionResult> {
  return safe(async () => {
    const staff = await requireAdmin();
    await prisma.server.update({ where: { id: serverId }, data: { staffOnly } });
    await audit(staff.id, "server.staff_only", { type: "server", id: serverId }, { staffOnly });
    if (staffOnly) await notifyWaitlist();
    refresh();
    revalidatePath("/admin/crafty");
    return ok(undefined, staffOnly ? "Marked staff-only, it no longer uses a customer spot" : "Now counts as a customer hosting spot");
  });
}

/** Re-creates / repairs the Cloudflare A + SRV records for a server (staff & admin). */
export async function resyncDns(serverId: string): Promise<ActionResult> {
  return safe(async () => {
    const { user: staff } = await requirePermission("canViewAllServers");
    assertServerInScope(staff, serverId);
    const res = await syncServerDns(serverId);
    await audit(staff.id, "server.update", { type: "server", id: serverId }, { dnsResync: res.status });
    refresh();
    revalidatePath(`/dashboard/servers/${serverId}`);
    if (res.status === "DISABLED") return fail("Cloudflare isn't configured, set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID");
    if (res.status === "ERROR") return fail(`DNS sync failed: ${res.error}`);
    return ok(undefined, res.status === "REMOVED" ? "No subdomain. DNS records removed" : "DNS records are live");
  });
}

/** Opt a server in or out of the public /status page (ADMIN only, audit-logged). Only name, version, players, MOTD and address are ever published. */
export async function setShowOnStatus(serverId: string, showOnStatus: boolean): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const server = await prisma.server.findUnique({ where: { id: serverId }, select: { id: true, subdomain: true } });
    if (!server) return fail("Server not found");
    if (showOnStatus && !server.subdomain) return fail("Give this server a subdomain first, the status page lists servers by address.");
    await prisma.server.update({ where: { id: serverId }, data: { showOnStatus } });
    await audit(admin.id, "server.show_on_status", { type: "server", id: serverId }, { showOnStatus });
    refresh();
    revalidatePath("/status");
    return ok(undefined, showOnStatus ? "Now listed on the public status page" : "Removed from the public status page");
  });
}
