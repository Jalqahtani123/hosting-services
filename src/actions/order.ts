"use server";

import { Prisma, type Edition, type Software } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { getCapacity } from "@/lib/capacity";
import { pickNode } from "@/lib/capacity-math";
import { computeQuote, customPrice, type PromoLike } from "@/lib/pricing";
import { SOFTWARE_INFO, versionsFor, defaultPort } from "@/lib/minecraft";
import { adjustWallet, InsufficientFundsError } from "@/lib/wallet";
import { allocatePorts, provisionServer, subdomainAvailable } from "@/lib/servers";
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
  planSlug: z.string().optional(),
  custom: z
    .object({
      ramGb: z.number().int().min(1),
      cpuCores: z.number().int().min(1),
      storageGb: z.number().int().min(5),
      databases: z.number().int().min(0),
      backupSlots: z.number().int().min(0),
    })
    .optional(),
  edition: z.enum(["JAVA", "BEDROCK"]),
  software: z.enum(["VANILLA", "PAPER", "PURPUR", "VELOCITY", "FORGE", "FABRIC", "NEOFORGE", "BEDROCK"]),
  version: z.string().min(1),
  presetId: z.string().optional().nullable(),
  addressMode: z.enum(["shared", "subdomain"]),
  subdomain: z.string().optional(),
  addons: z.array(z.string()).default([]),
  promoCode: z.string().optional(),
});

export type OrderInput = z.input<typeof orderSchema>;

export async function placeOrder(input: OrderInput): Promise<ActionResult<{ serverId: string }>> {
  return safe(async () => {
    const user = await requireUser();
    const parsed = orderSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const o = parsed.data;
    const settings = await prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } });

    // Software / version validation
    if (SOFTWARE_INFO[o.software as Software].edition !== o.edition) return fail("That software is not available for this edition");
    if (!versionsFor(o.software as Software).includes(o.version)) return fail("Unsupported version for this software");

    // Resources & base price
    let spec: { ramGb: number; cpuCores: number; storageGb: number; databases: number; backupSlots: number };
    let baseLine: { label: string; amount: number };
    let planId: string | null = null;
    if (o.planSlug) {
      const plan = await prisma.plan.findUnique({ where: { slug: o.planSlug } });
      if (!plan || !plan.active) return fail("That plan is no longer available");
      planId = plan.id;
      spec = { ramGb: plan.ramGb, cpuCores: plan.cpuCores, storageGb: plan.storageGb, databases: plan.databases, backupSlots: plan.backupSlots };
      baseLine = { label: `${plan.name} plan`, amount: plan.price };
    } else if (o.custom) {
      const c = o.custom;
      if (c.cpuCores > settings.maxCpuCores || c.storageGb > settings.maxStorageGb || c.databases > settings.maxDatabases || c.backupSlots > settings.maxBackupSlots) {
        return fail("Custom configuration exceeds the allowed limits");
      }
      spec = c;
      baseLine = { label: `Custom: ${c.ramGb} GB RAM · ${c.cpuCores} vCPU · ${c.storageGb} GB NVMe`, amount: customPrice(c, settings) };
    } else return fail("Choose a plan or a custom configuration");

    // Add-ons
    const wanted = new Set(o.addons);
    if (o.addressMode === "subdomain") wanted.add("custom-subdomain");
    else wanted.delete("custom-subdomain");
    const addons = await prisma.planAddon.findMany({ where: { slug: { in: [...wanted] }, active: true } });
    let subdomain: string | null = null;
    if (o.addressMode === "subdomain") {
      if (!addons.some((a) => a.kind === "CUSTOM_SUBDOMAIN")) return fail("Custom subdomains are currently unavailable");
      subdomain = (o.subdomain ?? "").trim().toLowerCase();
      const avail = await subdomainAvailable(subdomain);
      if (!avail.available) return fail(`Subdomain: ${avail.reason}`);
    }
    if (addons.some((a) => a.kind === "EXTRA_BACKUPS")) spec.backupSlots += 3;
    const dedicatedIp = addons.some((a) => a.kind === "DEDICATED_IP");

    // Promo
    const { promo, error: promoError } = await findPromo(o.promoCode ?? "", user.id);
    if (o.promoCode && !promo) return fail(promoError ?? "Invalid promo code");

    const quote = computeQuote(baseLine, addons.map((a) => ({ label: a.name, amount: a.price })), promo);
    const { maxOrderAmount } = effectiveLimits(user, settings);
    if (maxOrderAmount !== null && quote.total > maxOrderAmount) {
      return fail(`This order (${formatMoney(quote.total, settings.currency)}) is above the maximum allowed order of ${formatMoney(maxOrderAmount, settings.currency)}. Pick a smaller plan or contact support.`);
    }
    const monthly = quote.subtotal; // renewals are billed at the undiscounted price
    const preset = o.presetId ? await prisma.serverPreset.findUnique({ where: { id: o.presetId } }) : null;

    const run = () =>
      prisma.$transaction(
        async (tx) => {
          const cap = await getCapacity(tx);
          if (cap.diskPaused) throw new Error("New orders are paused for a few minutes while we free up storage on the host. Join the waitlist and we'll email you.");
          if (cap.spots.remaining < 1) throw new Error(`0 hosting spots available — currently full (${cap.spots.used}/${cap.spots.max} occupied). Join the waitlist and we'll email you.`);
          if (cap.remainingSlots < 1) throw new Error("Out of stock — no server slots are available right now. Join the waitlist and we'll email you.");
          if (spec.ramGb > cap.remainingRamGb) throw new Error(`Only ${cap.remainingRamGb} GB RAM is available right now.`);
          const nodes = await tx.node.findMany();
          // Crafty-linked and external nodes are listing-only: orders go to nodes this panel provisions.
          const orderable = new Set(nodes.filter((n) => n.provisioner !== "CRAFTY" && n.provisioner !== "EXTERNAL").map((n) => n.id));
          const nodeCap = pickNode(cap.nodes.filter((n) => orderable.has(n.id)), spec.ramGb);
          if (!nodeCap) throw new Error("No node has enough free capacity for this server.");
          const node = nodes.find((n) => n.id === nodeCap.id)!;
          const { port, bedrockPort } = await allocatePorts(tx, node.id, dedicatedIp ? defaultPort(o.software as Software) : undefined);
          const server = await tx.server.create({
            data: {
              name: o.name,
              ownerId: user.id,
              nodeId: node.id,
              planId,
              presetId: preset?.id ?? null,
              status: "INSTALLING",
              edition: o.edition as Edition,
              software: o.software as Software,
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

    void provisionServer(server.id).catch(() => undefined);
    if (subdomain) void syncServerDns(server.id);
    void notifyReferral(server.referral);
    void syncDiscordRole(user.id);
    void notifyDiscord("order", "🛒 New server order", `**${user.name ?? user.email}** ordered **${o.name}**`, [
      { name: "Total", value: formatMoney(quote.total, settings.currency), inline: true },
      { name: "Resources", value: `${spec.ramGb} GB · ${spec.cpuCores} vCPU · ${spec.storageGb} GB`, inline: true },
      { name: "Software", value: `${SOFTWARE_INFO[o.software as Software].label} ${o.version}`, inline: true },
      { name: "Address", value: subdomain ? `${subdomain}.${settings.domainSuffix}` : `${server.numericIp}:${server.port}` },
      ...(dedicatedIp ? [{ name: "⚠️ Action needed", value: "Dedicated IP add-on purchased — assign an IP in the admin panel." }] : []),
    ]);
    return ok({ serverId: server.id }, "Server ordered — installing now!");
  });
}
