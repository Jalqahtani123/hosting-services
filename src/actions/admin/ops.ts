"use server";

import { poolFromNodes } from "@/lib/ram-pool";
import { sellableLimit } from "@/lib/capacity-math";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { staffServerFilter } from "@/lib/staff-server-access";
import { requirePermission } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { sendCommand } from "@/lib/servers";
import { previewDemoData, purgeDemoData, type DemoDataReport } from "@/lib/purge";
import { PURGE_CONFIRMATION } from "@/lib/demo-data";
import { cleanupDemo, seedDemo, withEnvVar } from "@/lib/demo-mode";
import { promises as fsp } from "node:fs";
import { fail, ok, safe, type ActionResult } from "@/lib/action";
import { repairDnsDrift, scanDnsDrift, type DnsDriftReport } from "@/lib/dns";

const nodeSchema = z
  .object({
    id: z.string().optional(),
    name: z.string().trim().min(1).max(60),
    region: z.string().trim().min(1).max(60),
    flag: z.string().trim().max(8),
    publicIp: z.string().trim().min(1).max(64),
    internalHost: z.string().trim().max(128).nullable().optional(),
    provisioner: z.enum(["MOCK", "DOCKER", "PTERODACTYL", "CRAFTY", "EXTERNAL"]),
    externalRef: z.string().trim().max(64).nullable().optional(),
    maxSlots: z.number().int().min(0).max(10_000),
    maxRamGb: z.number().int().min(0).max(100_000),
    portRangeFrom: z.number().int().min(1024).max(65535),
    portRangeTo: z.number().int().min(1024).max(65535),
    status: z.enum(["ONLINE", "MAINTENANCE", "OFFLINE"]),
  })
  .refine((n) => n.portRangeTo >= n.portRangeFrom, "Port range end must be ≥ start");

export async function saveNode(input: z.input<typeof nodeSchema>): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = nodeSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const { id, ...data } = parsed.data;
    const row = { ...data, maxSlots: sellableLimit(data.maxSlots), internalHost: data.internalHost || null, externalRef: data.externalRef || null };
    const node = id ? await prisma.node.update({ where: { id }, data: row }) : await prisma.node.create({ data: { ...row, sortOrder: await prisma.node.count() } });
    // The Command center "Max RAM pool" is the same host total: keep it equal to the sum of the nodes.
    const all = await prisma.node.findMany({ select: { maxRamGb: true } });
    await prisma.siteSettings.update({ where: { id: "default" }, data: { maxRamGb: poolFromNodes(all) } });
    await audit(admin.id, "node.update", { type: "node", id: node.id }, row);
    revalidatePath("/admin/operations");
    return ok(undefined, "Node saved");
  });
}

export async function deleteNode(id: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const count = await prisma.server.count({ where: { nodeId: id, status: { notIn: ["TERMINATED", "ARCHIVED"] } } });
    if (count) return fail(`Move the ${count} server(s) off this node first`);
    await prisma.node.delete({ where: { id } });
    await audit(admin.id, "node.update", { type: "node", id }, { deleted: true });
    revalidatePath("/admin/operations");
    return ok(undefined, "Node deleted");
  });
}

const promoSchema = z.object({
  id: z.string().optional(),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{3,24}$/, "Codes are 3–24 letters, numbers, - or _"),
  type: z.enum(["PERCENT", "FIXED"]),
  value: z.number().int().min(1),
  maxUses: z.number().int().min(1).nullable(),
  expiresAt: z.string().nullable(),
  active: z.boolean(),
});

export async function savePromo(input: z.input<typeof promoSchema>): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = promoSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const { id, ...d } = parsed.data;
    if (d.type === "PERCENT" && d.value > 100) return fail("Percentage cannot exceed 100");
    const data = { ...d, expiresAt: d.expiresAt ? new Date(d.expiresAt) : null };
    const clash = await prisma.promoCode.findUnique({ where: { code: d.code } });
    if (clash && clash.id !== id) return fail("A promo with that code already exists");
    const promo = id ? await prisma.promoCode.update({ where: { id }, data }) : await prisma.promoCode.create({ data });
    await audit(admin.id, "promo.update", { type: "promo", id: promo.id }, { ...d });
    revalidatePath("/admin/operations");
    revalidatePath("/admin/settings");
    revalidatePath("/", "layout");
    return ok(undefined, "Promo code saved");
  });
}

export async function deletePromo(id: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    await prisma.promoCode.delete({ where: { id } });
    await audit(admin.id, "promo.update", { type: "promo", id }, { deleted: true });
    revalidatePath("/admin/operations");
    revalidatePath("/admin/settings");
    revalidatePath("/", "layout");
    return ok(undefined, "Promo deleted");
  });
}

/** 1-click maintenance broadcast: `/say` a message on every running server of a node (optionally flipping it to MAINTENANCE). */
export async function broadcastNode(nodeId: string, message: string, enterMaintenance: boolean): Promise<ActionResult> {
  return safe(async () => {
    const { user: admin } = await requirePermission("canBroadcastMaintenance");
    const text = message.replace(/[\r\n]+/g, " ").trim().slice(0, 200);
    if (!text) return fail("Write a message to broadcast");
    const node = await prisma.node.findUnique({ where: { id: nodeId } });
    if (!node) return fail("Node not found");
    const servers = await prisma.server.findMany({ where: { nodeId, status: "RUNNING", ...staffServerFilter(admin) }, select: { id: true } });
    let sent = 0;
    for (const s of servers) {
      try {
        await sendCommand(s.id, `say [Maintenance] ${text}`);
        sent++;
      } catch {
        /* server stopped meanwhile */
      }
    }
    if (enterMaintenance && node.status !== "MAINTENANCE") await prisma.node.update({ where: { id: nodeId }, data: { status: "MAINTENANCE" } });
    await audit(admin.id, "node.update", { type: "node", id: nodeId }, { broadcast: text, sent, maintenance: enterMaintenance });
    revalidatePath("/admin/operations");
    revalidatePath("/admin/servers");
    revalidatePath("/status");
    return ok(undefined, `Broadcast sent to ${sent} running server(s)${enterMaintenance ? " · node in maintenance (new orders skip it)" : ""}`);
  });
}

/* ───────────── Clean slate: purge demo / test data ───────────── */

export async function getDemoDataReport(): Promise<ActionResult<DemoDataReport>> {
  return safe(async () => {
    await requireAdmin();
    return ok(await previewDemoData());
  });
}

/** Admin-only. Requires the exact confirmation text "PURGE". */
export async function purgeDemoDataAction(confirmationText: string): Promise<ActionResult<DemoDataReport>> {
  return safe(async () => {
    const admin = await requireAdmin();
    if (confirmationText !== PURGE_CONFIRMATION) return fail(`Type ${PURGE_CONFIRMATION} to confirm`);
    const report = await purgeDemoData();
    await audit(admin.id, "ADMIN_PURGED_DEMO_DATA", { type: "system", id: "demo-data" }, report);
    revalidatePath("/", "layout");
    const total = report.users + report.servers + report.tickets + report.transactions + report.nodes + report.promoCodes;
    return ok(report, total ? `Removed ${report.users} demo account(s), ${report.servers} server(s), ${report.tickets} ticket(s), ${report.transactions} ledger row(s), ${report.nodes} node(s) and ${report.promoCodes} promo code(s)` : "No demo data found, nothing to remove");
  });
}

/** Compare every server's DNS (A + SRV) in the database with Cloudflare. ADMIN only. */
export async function runDnsDriftScan(): Promise<ActionResult<DnsDriftReport>> {
  return safe(async () => {
    await requireAdmin();
    const report = await scanDnsDrift();
    if (!report.configured) return ok(report, "DNS automation is off");
    return ok(report, report.rows.length ? `${report.rows.length} DNS problem(s) found` : "DNS is in sync");
  });
}

/** Re-sync every drifted server (and remove orphan panel records). ADMIN only. */
export async function repairAllDns(): Promise<ActionResult<DnsDriftReport>> {
  return safe(async () => {
    const admin = await requireAdmin();
    const result = await repairDnsDrift();
    await audit(admin.id, "dns.repair", { type: "dns", id: "bulk" }, result);
    const report = await scanDnsDrift();
    revalidatePath("/admin/operations");
    const msg = `Repaired ${result.repaired} server(s)${result.orphansRemoved ? `, removed ${result.orphansRemoved} orphan record(s)` : ""}${result.failed ? `, ${result.failed} failed` : ""}`;
    return result.failed ? fail(`${msg}: ${result.errors[0]}`) : ok(report, msg);
  });
}

const ENV_FILE = () => process.env.APP_ENV_FILE || "/DATA/AppData/mc-hosting/.env";

/** Best effort: keeps DEMO_MODE in the persistent .env in step with the Admin button so a restart does not undo it. */
async function writeDemoFlag(value: "true" | "false"): Promise<boolean> {
  try {
    const file = ENV_FILE();
    const cur = await fsp.readFile(file, "utf8");
    await fsp.writeFile(file, withEnvVar(cur, "DEMO_MODE", value));
    return true;
  } catch {
    return false;
  }
}

/** One click: hides every demo banner and removes only the plans tagged as demo. Users, wallets and servers are never touched. */
export async function disableDemoMode(): Promise<ActionResult<{ removed: number; kept: number; envUpdated: boolean }>> {
  return safe(async () => {
    const admin = await requireAdmin();
    await prisma.siteSettings.upsert({ where: { id: "default" }, update: { demoDisabled: true }, create: { id: "default", demoDisabled: true } });
    const r = await cleanupDemo(prisma, () => {});
    const envUpdated = await writeDemoFlag("false");
    await audit(admin.id, "ADMIN_DISABLED_DEMO_MODE", { type: "system", id: "demo-mode" }, { ...r, envUpdated });
    revalidatePath("/", "layout");
    return ok({ ...r, envUpdated }, `Demo Mode off: ${r.removed} demo plan(s) removed${r.kept ? `, ${r.kept} kept because customers use them` : ""}${envUpdated ? "" : ". Also set DEMO_MODE=false in your .env"}`);
  });
}

/** Turns Demo Mode back on (only effective while DEMO_MODE / test keys allow it) and re-adds starter plans if there are none. */
export async function enableDemoMode(): Promise<ActionResult<{ plans: number }>> {
  return safe(async () => {
    const admin = await requireAdmin();
    await prisma.siteSettings.upsert({ where: { id: "default" }, update: { demoDisabled: false }, create: { id: "default", demoDisabled: false } });
    await writeDemoFlag("true");
    const r = await seedDemo(prisma, () => {});
    await audit(admin.id, "ADMIN_ENABLED_DEMO_MODE", { type: "system", id: "demo-mode" }, r);
    revalidatePath("/", "layout");
    return ok(r, "Demo Mode on");
  });
}
