"use server";

import { parseBannerUrl } from "@/lib/listing-banner";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireStaff, requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { assertServerPerm, getServerAccess } from "@/lib/access";
import { assertServerInScope } from "@/lib/staff-scope";
import { fileStore } from "@/lib/files";
import { parseProperties, DEFAULT_PROPERTIES } from "@/lib/properties";
import { addonFolder } from "@/lib/modrinth";
import { worldInfo } from "@/lib/world";
import { sendCommand } from "@/lib/servers";
import { buildCron, shiftCronEarlier, type ScheduleSpec } from "@/lib/schedule-builder";
import { quoteUpgrade } from "@/lib/upgrade-quote";
import { getPlanConfig } from "@/lib/plan-config-server";
import { vcpuFor } from "@/lib/plan-config";
import { upgradedSpec } from "@/lib/packages";
import { getCapacity } from "@/lib/capacity";
import { effectiveLimits } from "@/lib/limits";
import { adjustWallet, InsufficientFundsError } from "@/lib/wallet";
import { formatMoney } from "@/lib/money";
import { audit } from "@/lib/audit";
import { logActivity } from "@/lib/activity";
import { slugify } from "@/lib/utils";
import { parsePresetItems } from "@/lib/catalog";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

const page = (id: string) => `/dashboard/servers/${id}`;

/* ───────────── Lag profiler ───────────── */

export type ProfileContext = {
  viewDistance: number | null;
  simulationDistance: number | null;
  maxPlayers: number | null;
  plugins: number;
  hasSpark: boolean;
  crashes24h: number;
  oom24h: number;
  worldMb: number | null;
};

export async function getProfileContext(serverId: string): Promise<ActionResult<ProfileContext>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "console");
    const local = server.provisioner === "MOCK" || server.provisioner === "DOCKER" || server.provisioner === "PTERODACTYL";
    const store = local ? fileStore(server) : null;
    const props = store ? parseProperties(await store.read("/server.properties").catch(() => DEFAULT_PROPERTIES)) : {};
    const addons = store ? (await store.list(addonFolder(server.software)).catch(() => [])).filter((e) => e.name.endsWith(".jar")) : [];
    const since = new Date(Date.now() - 86_400_000);
    const [crashes24h, oom24h] = await Promise.all([
      prisma.crashEvent.count({ where: { serverId, createdAt: { gte: since } } }),
      prisma.crashEvent.count({ where: { serverId, kind: "OOM", createdAt: { gte: since } } }),
    ]);
    const world = server.provisioner === "MOCK" || server.provisioner === "DOCKER" ? await worldInfo(server).catch(() => null) : null;
    const n = (k: string) => (props[k] !== undefined && props[k] !== "" ? Number(props[k]) : null);
    return ok({
      viewDistance: n("view-distance"),
      simulationDistance: n("simulation-distance"),
      maxPlayers: n("max-players"),
      plugins: addons.length,
      hasSpark: addons.some((a) => /^spark/i.test(a.name)),
      crashes24h,
      oom24h,
      worldMb: world?.totalMb ?? null,
    });
  });
}

export async function runSparkProfiler(serverId: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "console");
    if (server.status !== "RUNNING") return fail("Start the server first");
    await sendCommand(serverId, "spark profiler start --timeout 30");
    await logActivity(serverId, user.id, "profiler.spark", "Started a 30-second spark profile");
    return ok(undefined, "Profiling for 30 seconds, the report link appears in the console");
  });
}

/* ───────────── Visual scheduler ───────────── */

const scheduleSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(60),
  spec: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("daily"), time: z.string() }),
    z.object({ kind: z.literal("weekly"), time: z.string(), days: z.array(z.number().int().min(0).max(6)) }),
    z.object({ kind: z.literal("every"), hours: z.number().int() }),
  ]),
  action: z.enum(["RESTART", "BACKUP", "SAVE", "COMMAND", "START", "STOP"]),
  commands: z.string().max(2000).optional(),
  warnings: z.array(z.number().int().refine((m) => [1, 5, 10, 15, 30].includes(m))).max(4).default([]),
  warn10s: z.boolean().default(false),
  enabled: z.boolean().default(true),
});

export type ScheduleInput = z.input<typeof scheduleSchema>;

/** Creates the main task plus "say …" countdown-warning companion tasks (deleted / replaced together). */
export async function saveScheduleBuilder(serverId: string, input: ScheduleInput): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    await assertServerPerm(serverId, user, "schedules");
    const parsed = scheduleSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const d = parsed.data;
    let cron: string;
    try {
      cron = buildCron(d.spec as ScheduleSpec);
    } catch (err) {
      return fail(err instanceof Error ? err.message : "Invalid schedule");
    }
    if (d.action === "COMMAND" && !d.commands?.trim()) return fail("Enter at least one command");
    const action = d.action === "SAVE" ? "COMMAND" : d.action;
    const payload = d.action === "SAVE" ? "save-all" : d.action === "COMMAND" ? d.commands : d.action === "RESTART" && d.warn10s ? JSON.stringify({ warn10s: true }) : null;
    const verb = d.action === "RESTART" ? "restarting" : d.action === "STOP" ? "shutting down" : d.action === "BACKUP" ? "backing up" : null;
    if (!d.id && (await prisma.scheduledTask.count({ where: { serverId, parentId: null } })) >= 20) return fail("Maximum of 20 schedules per server");

    await prisma.$transaction(async (tx) => {
      let id = d.id;
      if (id) {
        const existing = await tx.scheduledTask.findFirst({ where: { id, serverId } });
        if (!existing) throw new Error("Schedule not found");
        await tx.scheduledTask.update({ where: { id }, data: { name: d.name, cron, action, payload, enabled: d.enabled } });
        await tx.scheduledTask.deleteMany({ where: { parentId: id } });
      } else {
        id = (await tx.scheduledTask.create({ data: { serverId, name: d.name, cron, action, payload, enabled: d.enabled } })).id;
      }
      if (verb) {
        for (const m of [...new Set(d.warnings)].sort((a, b) => b - a)) {
          await tx.scheduledTask.create({
            data: {
              serverId,
              parentId: id,
              name: `${d.name}, ${m} min warning`,
              cron: shiftCronEarlier(d.spec as ScheduleSpec, m),
              action: "COMMAND",
              payload: `say ⚠ Server ${verb} in ${m} minute${m > 1 ? "s" : ""}!`,
              enabled: d.enabled,
            },
          });
        }
      }
    });
    await logActivity(serverId, user.id, "schedule.save", `${d.name}: ${cron}`);
    revalidatePath(page(serverId));
    return ok(undefined, "Schedule saved");
  });
}

/* ───────────── Mid-cycle upgrade / downgrade ───────────── */

async function upgradeContext(serverId: string, ramGb: number) {
  const user = await requireUser();
  const { server } = await assertServerPerm(serverId, user, "billing");
  const settings = await prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } });
  const cfg = await getPlanConfig();
  ramGb = Math.round(ramGb);
  // Slider servers follow the formula; package servers keep their package's vCPU / player rule consistent (see upgradedSpec)
  const next = upgradedSpec({ ramGb: server.ramGb, cpuCores: server.vcpuCount ?? server.cpuCores, maxPlayers: server.maxPlayers, fromPackage: !!server.planId }, ramGb, cfg, vcpuFor(ramGb, cfg.vcpuTiers));
  const cpuCores = next.cpuCores;
  const maxPlayers = next.maxPlayers;
  const quote = quoteUpgrade(server, { ramGb }, cfg.pricePerGbQar * 100);
  const cap = await getCapacity();
  const extraRam = ramGb - server.ramGb;
  const node = server.nodeId ? cap.nodes.find((n) => n.id === server.nodeId) : null;
  const freeRam = Math.min(cap.global.remainingRamGb, node ? node.remainingRamGb : Infinity);
  let reason: string | null = null;
  if (server.isTrial) reason = "Free trial servers can't be upgraded yet. Use Keep Server & Renew first, then upgrade.";
  else if (server.isExternal || server.monthlyPrice <= 0) reason = "This server isn't billed through the wallet, ask support to change it.";
  else if (server.billingState !== "ACTIVE") reason = "Renew the server first.";
  else if (!Number.isFinite(ramGb) || ramGb < cfg.minRamGb || ramGb > cfg.maxRamGb) reason = `Choose between ${cfg.minRamGb} and ${cfg.maxRamGb} GB RAM.`;
  else if (extraRam > 0 && server.countsTowardPool && extraRam > freeRam) reason = `Only ${freeRam} GB more RAM is free on this host right now.`;
  else {
    const { maxOrderAmount } = effectiveLimits(user, settings);
    if (maxOrderAmount !== null && quote.charge > maxOrderAmount) reason = `This change costs ${formatMoney(quote.charge, settings.currency)}, above the ${formatMoney(maxOrderAmount, settings.currency)} limit.`;
  }
  return { user, server, settings, quote, reason, freeRam, cfg, ramGb, cpuCores, maxPlayers };
}

export async function previewUpgrade(serverId: string, ramGb: number) {
  return safe(async () => {
    const c = await upgradeContext(serverId, ramGb);
    const poolMax = c.server.ramGb + (c.server.countsTowardPool ? c.freeRam : c.cfg.maxRamGb);
    return ok({ ...c.quote, reason: c.reason, minRam: c.cfg.minRamGb, maxRam: Math.max(c.server.ramGb, Math.min(c.cfg.maxRamGb, poolMax)), cpuCores: c.cpuCores, wallet: c.user.walletBalance });
  });
}

export async function upgradeServer(serverId: string, requestedRamGb: number): Promise<ActionResult> {
  return safe(async () => {
    const { user, server, settings, quote, reason, ramGb, cpuCores, maxPlayers } = await upgradeContext(serverId, requestedRamGb);
    if (reason) return fail(reason);
    if (ramGb === server.ramGb && cpuCores === server.cpuCores && maxPlayers === (server.maxPlayers ?? maxPlayers)) return fail("Nothing changed");
    const label = `${server.ramGb} GB / ${server.cpuCores} vCPU → ${ramGb} GB / ${cpuCores} vCPU (${quote.daysLeft} days left)`;
    try {
      await prisma.$transaction(
        async (tx) => {
          if (ramGb > server.ramGb && server.countsTowardPool) {
            const cap = await getCapacity(tx);
            if (ramGb - server.ramGb > cap.global.remainingRamGb) throw new Error("Not enough free RAM on the host any more, try a smaller change.");
          }
          if (quote.charge > 0) {
            const t = await adjustWallet(tx, { userId: server.ownerId, amount: -quote.charge, type: "UPGRADE", note: `Plan change: ${server.name}`, serverId, actorId: user.id });
            await tx.walletTransaction.update({ where: { id: t.id }, data: { details: [{ label: `Prorated upgrade, ${label}`, amount: quote.charge }] } });
          } else if (quote.refund > 0) {
            // Never credit back more than was actually paid for this server in the current cycle (promo-discounted
            // orders, earlier refunds, or a since-raised per-GB price must not turn a downgrade into free wallet money).
            const cycleStart = server.expiresAt ? new Date(server.expiresAt.getTime() - 30 * 86_400_000) : new Date(0);
            const paid = await tx.walletTransaction.aggregate({
              where: { serverId, createdAt: { gte: cycleStart }, type: { in: ["SERVER_PURCHASE", "RENEWAL", "UPGRADE", "REFUND"] } },
              _sum: { amount: true },
            });
            const refund = Math.min(quote.refund, Math.max(0, -(paid._sum.amount ?? 0)));
            quote.refund = refund;
            if (refund > 0) {
              const t = await adjustWallet(tx, { userId: server.ownerId, amount: refund, type: "REFUND", note: `Plan change credit: ${server.name}`, serverId, actorId: user.id });
              await tx.walletTransaction.update({ where: { id: t.id }, data: { details: [{ label: `Prorated downgrade credit, ${label}`, amount: refund }] } });
            }
          }
          await tx.server.update({ where: { id: serverId }, data: { ramGb, cpuCores, vcpuCount: cpuCores, maxPlayers, monthlyPrice: quote.newMonthly, startupDirty: true } });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (err) {
      if (err instanceof InsufficientFundsError) return fail(`Your wallet needs ${formatMoney(quote.charge, settings.currency)} for this change, top up first.`);
      throw err;
    }
    await audit(user.id, "server.update", { type: "server", id: serverId }, { upgrade: label, charge: quote.charge, refund: quote.refund, newMonthly: quote.newMonthly });
    await logActivity(serverId, user.id, "billing.plan_change", label);
    revalidatePath(page(serverId));
    return ok(undefined, quote.charge ? `Upgraded, ${formatMoney(quote.charge, settings.currency)} charged. Restart to apply.` : quote.refund ? `Changed, ${formatMoney(quote.refund, settings.currency)} credited back. Restart to apply.` : "Plan changed, restart to apply.");
  });
}

/* ───────────── Server → reusable template (staff & admin) ───────────── */

const TEMPLATE_PROPS = ["difficulty", "gamemode", "pvp", "view-distance", "simulation-distance", "max-players", "spawn-protection", "allow-flight", "white-list", "hardcore", "enable-command-block"];

export async function saveServerAsTemplate(serverId: string, name: string): Promise<ActionResult> {
  return safe(async () => {
    const { user: staff } = await requirePermission("canCloneTemplates");
    assertServerInScope(staff, serverId);
    const server = await prisma.server.findUniqueOrThrow({ where: { id: serverId }, include: { preset: true } });
    const title = name.trim().slice(0, 60) || `${server.name} template`;
    let properties: Record<string, string> = {};
    let extra = 0;
    try {
      const store = fileStore(server);
      const props = parseProperties(await store.read("/server.properties"));
      properties = Object.fromEntries(TEMPLATE_PROPS.filter((k) => props[k] !== undefined).map((k) => [k, props[k]]));
      extra = (await store.list(addonFolder(server.software)).catch(() => [])).filter((e) => e.name.endsWith(".jar")).length;
    } catch {
      /* remote / external server: template from settings only */
    }
    const items = server.preset ? parsePresetItems(server.preset.items) : [];
    const custom = Math.max(0, extra - items.filter((i) => i.kind !== "CONFIG").length);
    const preset = await prisma.serverPreset.create({
      data: {
        slug: `${slugify(title)}-${Date.now().toString(36)}`,
        name: title,
        description: `Cloned from ${server.name}${custom ? ` · plus ${custom} custom plugin(s) to copy manually` : ""}`,
        icon: server.preset?.icon ?? "📋",
        edition: server.edition,
        software: server.software,
        version: server.version,
        javaVersion: server.javaVersion,
        recommendedRamGb: server.ramGb,
        items: items as unknown as Prisma.InputJsonValue,
        properties,
        featured: false,
        active: false,
        sortOrder: await prisma.serverPreset.count(),
      },
    });
    await audit(staff.id, "preset.update", { type: "preset", id: preset.id }, { clonedFrom: serverId });
    revalidatePath("/admin/presets");
    return ok(undefined, `Template “${title}” saved (hidden until you activate it in Preset builder)`);
  });
}

/* ───────────── Activity feed ───────────── */

export type ActivityRow = { id: string; action: string; detail: string | null; createdAt: string; who: string | null; staff: boolean };

export async function getActivity(serverId: string, before?: string): Promise<ActionResult<ActivityRow[]>> {
  return safe(async () => {
    const user = await requireUser();
    const access = await getServerAccess(serverId, user);
    if (!access || !(access.perms.owner || access.perms.staff || access.perms.subusers || access.perms.settings)) return fail("You do not have permission to view the activity log");
    const rows = await prisma.serverActivity.findMany({
      where: { serverId, ...(before ? { createdAt: { lt: new Date(before) } } : {}) },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { user: { select: { email: true, name: true, role: true } } },
    });
    return ok(
      rows.map((r) => ({
        id: r.id,
        action: r.action,
        detail: r.detail,
        createdAt: r.createdAt.toISOString(),
        who: r.user ? r.user.name || r.user.email : null,
        staff: !!r.user && r.user.role !== "USER",
      })),
    );
  });
}

/* ───────────── Public directory opt-in ───────────── */

export async function setListing(serverId: string, listed: boolean, blurb: string, bannerUrl = ""): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    await assertServerPerm(serverId, user, "settings");
    const text = blurb.replace(/[\r\n]+/g, " ").trim().slice(0, 140);
    const banner = parseBannerUrl(bannerUrl);
    if (banner.error) return fail(banner.error);
    await prisma.server.update({ where: { id: serverId }, data: { listed, listingBlurb: text || null, listingBannerUrl: banner.url } });
    await logActivity(serverId, user.id, "server.listing", listed ? "Listed in the public directory" : "Hidden from the public directory");
    revalidatePath(page(serverId));
    revalidatePath("/servers");
    return ok(undefined, listed ? "Your server is now listed on the public server directory" : "Removed from the public directory");
  });
}
