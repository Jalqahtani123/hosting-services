"use server";

import { Prisma, type Edition, type Node, type Software } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { getCapacity } from "@/lib/capacity";
import { pickNode } from "@/lib/capacity-math";
import { computeQuote, type PromoLike } from "@/lib/pricing";
import { SOFTWARE_INFO, defaultPort } from "@/lib/minecraft";
import { adjustWallet, InsufficientFundsError } from "@/lib/wallet";
import * as serversLib from "@/lib/servers";
import { allocatePorts, loadServer, powerServer, provisionServer, subdomainAvailable } from "@/lib/servers";
import { installModrinth } from "@/lib/modrinth";
import { liveUsedPorts } from "@/lib/port-scan";
import { craftyConfigured } from "@/lib/crafty";
import { getPlanConfig } from "@/lib/plan-config-server";
import { SOFTWARE_KEYS, buildOrderSpec } from "@/lib/plan-config";
import { SOFTWARE_CARDS, versionsForKey } from "@/lib/plan-software";
import { syncServerDns } from "@/lib/dns";
import { notifyReferral, rewardReferralInTx } from "@/lib/referrals";
import { syncDiscordRole } from "@/lib/discord-roles";
import { audit } from "@/lib/audit";
import { notifyDiscord } from "@/lib/discord";
import { formatMoney } from "@/lib/money";
import { effectiveLimits } from "@/lib/limits";
import { BILLING_PERIOD_DAYS } from "@/lib/scheduler";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

export async function checkSubdomain(name: string): Promise<{ available: boolean; reason?: string }> {
  return subdomainAvailable(name.trim().toLowerCase());
}

async function findPromo(code: string, userId: string | null): Promise<{ promo: (PromoLike & { id: string }) | null; error?: string }> {
  const c = code.trim().toUpperCase();
  if (!c) return { promo: null };
  const promo = await prisma.promoCode.findUnique({ where: { code: c } });
  if (!promo || !promo.active) return { promo: null, error: "Promo code not found" };
  if (promo.expiresAt && promo.expiresAt < new Date()) return { promo: null, error: "This promo code has expired" };
  if (promo.maxUses !== null && promo.uses >= promo.maxUses) return { promo: null, error: "This promo code has reached its usage limit" };
  if (userId) {
    const used = await prisma.promoRedemption.findFirst({ where: { promoId: promo.id, userId } });
    if (used) return { promo: null, error: "You have already used this promo code" };
  }
  return { promo: { id: promo.id, type: promo.type, value: promo.value, code: promo.code } };
}

export async function validatePromo(code: string): Promise<ActionResult<{ type: "PERCENT" | "FIXED"; value: number; code: string }>> {
  const user = await requireUser().catch(() => null);
  const { promo, error } = await findPromo(code, user?.id ?? null);
  if (!promo) return fail(error ?? "Invalid code");
  return ok({ type: promo.type, value: promo.value, code: promo.code! });
}

const orderSchema = z.object({
  name: z.string().trim().min(3, "Server name must be at least 3 characters").max(40),
  ramGb: z.number().finite(),
  software: z.enum(SOFTWARE_KEYS),
  version: z.string().min(1),
  presetId: z.string().optional().nullable(),
  addressMode: z.enum(["shared", "subdomain"]),
  subdomain: z.string().optional(),
  addons: z.array(z.string()).default([]),
  promoCode: z.string().optional(),
});

export type OrderInput = z.input<typeof orderSchema>;

/** Optional `provisioningReady(node)` from @/lib/servers (added by the provisioning builder). Looked up dynamically so this file builds either way. */
async function nodeProvisioningProblem(node: Node): Promise<string | null> {
  const fn = (serversLib as Record<string, unknown>)["provisioning" + "Ready"] as ((n: Node) => unknown) | undefined;
  if (typeof fn === "function") {
    const r = await fn(node);
    if (r === false) return PROVISIONING_OFFLINE;
    if (r && typeof r === "object" && "ok" in r && (r as { ok: unknown }).ok === false) {
      const reason = (r as { reason?: unknown; error?: unknown }).reason ?? (r as { error?: unknown }).error;
      return typeof reason === "string" && reason ? reason : PROVISIONING_OFFLINE;
    }
    return null;
  }
  return node.provisioner === "CRAFTY" && !craftyConfigured() ? PROVISIONING_OFFLINE : null;
}

const PROVISIONING_OFFLINE = "Server provisioning isn't connected yet — please try again later";

function capacityProblem(cap: Awaited<ReturnType<typeof getCapacity>>, ramGb: number): string | null {
  if (cap.diskPaused) return "New orders are paused for a few minutes while we free up storage on the host. Join the waitlist and we'll email you.";
  if (cap.spots.remaining < 1) return `0 hosting spots available — currently full (${cap.spots.used}/${cap.spots.max} occupied). Join the waitlist and we'll email you.`;
  if (cap.remainingSlots < 1) return "Out of stock — no server slots are available right now. Join the waitlist and we'll email you.";
  if (ramGb > cap.remainingRamGb) return `Only ${cap.remainingRamGb} GB RAM is available right now.`;
  return null;
}

/** Bedrock crossplay: install without starting, drop Geyser + Floodgate into plugins/, then boot once. Never leaves the server stuck stopped. */
async function provisionWithGeyser(serverId: string) {
  try {
    await provisionServer(serverId, { start: false });
    try {
      const server = await loadServer(serverId);
      for (const slug of ["geyser", "floodgate"]) await installModrinth(server, slug);
    } catch (err) {
      console.error(`[order] Geyser install failed for ${serverId}`, err);
    }
    await powerServer(serverId, "start");
  } catch (err) {
    console.error(`[order] provisioning ${serverId} failed`, err);
  }
}

export async function placeOrder(input: OrderInput): Promise<ActionResult<{ serverId: string }>> {
  return safe(async () => {
    const user = await requireUser();
    const parsed = orderSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const o = parsed.data;
    const settings = await prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } });
    const cfg = await getPlanConfig();

    // Software / version validation (allowed list comes from the admin-managed config)
    if (!cfg.allowedSoftware.includes(o.software)) return fail("That software isn't available right now");
    const card = SOFTWARE_CARDS[o.software];
    if (!versionsForKey(o.software).includes(o.version)) return fail("Unsupported version for this software");
    const software: Software = card.software;
    const edition: Edition = SOFTWARE_INFO[software].edition;

    // Resources & price are ALWAYS recomputed here from CustomPlanConfig — client numbers are only a RAM request.
    const base = buildOrderSpec(o.ramGb, cfg);
    const spec = { ramGb: base.ramGb, cpuCores: base.cpuCores, storageGb: base.storageGb, databases: 1, backupSlots: base.backupSlots };
    const planId: string | null = null;
    const baseLine = { label: `Custom: ${spec.ramGb} GB RAM · ${spec.cpuCores} vCPU · ${spec.storageGb} GB NVMe`, amount: base.monthlyMinor };

    // Add-ons (the custom subdomain is priced from CustomPlanConfig, not from a PlanAddon row)
    const addons = await prisma.planAddon.findMany({ where: { slug: { in: o.addons }, active: true, kind: { not: "CUSTOM_SUBDOMAIN" } } });
    let subdomain: string | null = null;
    const extraLines: { label: string; amount: number }[] = [];
    if (o.addressMode === "subdomain") {
      subdomain = (o.subdomain ?? "").trim().toLowerCase();
      const avail = await subdomainAvailable(subdomain);
      if (!avail.available) return fail(`Subdomain: ${avail.reason}`);
      const fee = cfg.customSubdomainPriceQar * 100;
      if (fee > 0) extraLines.push({ label: "Custom subdomain", amount: fee });
    }
    if (addons.some((a) => a.kind === "EXTRA_BACKUPS")) spec.backupSlots += 3;
    const dedicatedIp = addons.some((a) => a.kind === "DEDICATED_IP");

    // Promo
    const { promo, error: promoError } = await findPromo(o.promoCode ?? "", user.id);
    if (o.promoCode && !promo) return fail(promoError ?? "Invalid promo code");

    const quote = computeQuote(baseLine, [...extraLines, ...addons.map((a) => ({ label: a.name, amount: a.price }))], promo);
    const { maxOrderAmount } = effectiveLimits(user, settings);
    if (maxOrderAmount !== null && quote.total > maxOrderAmount) {
      return fail(`This order (${formatMoney(quote.total, settings.currency)}) is above the maximum allowed order of ${formatMoney(maxOrderAmount, settings.currency)}. Pick a smaller plan or contact support.`);
    }
    const monthly = quote.subtotal; // renewals are billed at the undiscounted price
    const preset = o.presetId ? await prisma.serverPreset.findUnique({ where: { id: o.presetId } }) : null;
    if (o.presetId && (!preset || !preset.active)) return fail("That preset is no longer available");
    if (preset && preset.software !== software) return fail("That preset needs different software — pick the matching software card");

    // Pre-flight (outside the transaction): choose the node, make sure we can really provision there, and
    // collect ports that are bound live outside the database so the allocator never hands them out.
    const pre = await getCapacity();
    const preProblem = capacityProblem(pre, spec.ramGb);
    if (preProblem) return fail(preProblem);
    const allNodes = await prisma.node.findMany();
    // EXTERNAL nodes are listing-only; Crafty nodes are orderable once Crafty is connected.
    const isOrderable = (n: Node) => n.provisioner !== "EXTERNAL" && (n.provisioner !== "CRAFTY" || craftyConfigured());
    const orderableIds = new Set(allNodes.filter(isOrderable).map((n) => n.id));
    const preNodeCap = pickNode(pre.nodes.filter((n) => orderableIds.has(n.id)), spec.ramGb);
    if (!preNodeCap) return fail("No node has enough free capacity for this server.");
    const preNode = allNodes.find((n) => n.id === preNodeCap.id)!;
    const notReady = await nodeProvisioningProblem(preNode);
    if (notReady) return fail(notReady);
    const liveUsed = await liveUsedPorts().catch(() => ({ tcp: [] as number[], udp: [] as number[] }));

    const run = () =>
      prisma.$transaction(
        async (tx) => {
          const cap = await getCapacity(tx);
          const problem = capacityProblem(cap, spec.ramGb);
          if (problem) throw new Error(problem);
          // Same node as the pre-flight check, so provisioning readiness was verified for it.
          const nodeCap = pickNode(cap.nodes.filter((n) => n.id === preNode.id), spec.ramGb);
          if (!nodeCap) throw new Error("Capacity changed while ordering — please try again.");
          const node = preNode;
          const { port, bedrockPort } = await allocatePorts(tx, node.id, dedicatedIp ? defaultPort(software) : undefined, liveUsed);
          const server = await tx.server.create({
            data: {
              name: o.name,
              ownerId: user.id,
              nodeId: node.id,
              planId,
              presetId: preset?.id ?? null,
              status: "INSTALLING",
              edition,
              software,
              bedrockEnabled: card.bedrockEnabled,
              version: o.version,
              ...spec,
              numericIp: node.publicIp,
              port,
              bedrockPort,
              subdomain,
              javaVersion: preset?.javaVersion ?? null,
              desiredRunning: true,
              provisioner: node.provisioner,
              monthlyPrice: monthly,
              expiresAt: new Date(Date.now() + BILLING_PERIOD_DAYS * 86_400_000),
              jvmPreset: spec.ramGb >= 8 ? "ZGC" : "AIKAR",
            },
          });
          if (quote.total > 0) {
            const walletTx = await adjustWallet(tx, {
              userId: user.id,
              amount: -quote.total,
              type: "SERVER_PURCHASE",
              note: `Order: ${o.name} (${quote.lines.map((l) => l.label).join(" + ")})${promo ? ` · promo ${promo.code}` : ""}`,
              serverId: server.id,
            });
            await tx.walletTransaction.update({
              where: { id: walletTx.id },
              data: {
                details: [
                  ...quote.lines.map((l) => ({ label: `${l.label} — ${o.name} (30 days)`, amount: l.amount })),
                  ...(quote.discount ? [{ label: `Promo ${promo?.code ?? ""}`, amount: -quote.discount }] : []),
                ],
              },
            });
          }
          if (promo) {
            await tx.promoCode.update({ where: { id: promo.id }, data: { uses: { increment: 1 } } });
            await tx.promoRedemption.create({ data: { promoId: promo.id, userId: user.id, serverId: server.id, discount: quote.discount } });
          }
          await audit(user.id, "server.create", { type: "server", id: server.id }, { total: quote.total, ramGb: spec.ramGb, node: node.name, dedicatedIp }, tx);
          const referral = await rewardReferralInTx(tx, user.id, quote.total);
          return Object.assign(server, { referral });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

    let server;
    for (let attempt = 0; ; attempt++) {
      try {
        server = await run();
        break;
      } catch (err) {
        if (err instanceof InsufficientFundsError) return fail("Insufficient balance — open a Top-Up ticket to add funds.");
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034" && attempt < 2) continue;
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return fail("That subdomain or port was just taken — please try again.");
        throw err;
      }
    }

    if (card.bedrockEnabled) void provisionWithGeyser(server.id);
    else void provisionServer(server.id).catch(() => undefined);
    if (subdomain) void syncServerDns(server.id);
    void notifyReferral(server.referral);
    void syncDiscordRole(user.id);
    void notifyDiscord("order", "🛒 New server order", `**${user.name ?? user.email}** ordered **${o.name}**`, [
      { name: "Total", value: formatMoney(quote.total, settings.currency), inline: true },
      { name: "Resources", value: `${spec.ramGb} GB · ${spec.cpuCores} vCPU · ${spec.storageGb} GB`, inline: true },
      { name: "Software", value: `${card.bedrockEnabled ? "Paper + Geyser" : SOFTWARE_INFO[software].label} ${o.version}`, inline: true },
      { name: "Address", value: subdomain ? `${subdomain}.${settings.domainSuffix}` : `${server.numericIp}:${server.port}` },
      ...(dedicatedIp ? [{ name: "⚠️ Action needed", value: "Dedicated IP add-on purchased — assign an IP in the admin panel." }] : []),
    ]);
    return ok({ serverId: server.id }, "Server ordered — installing now!");
  });
}
