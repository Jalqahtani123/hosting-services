"use server";

import { Prisma, type Edition, type Node, type Software } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { getCapacity } from "@/lib/capacity";
import { fullSpotsMessage, pickNode } from "@/lib/capacity-math";
import { computeQuote, type PromoLike } from "@/lib/pricing";
import { SOFTWARE_INFO } from "@/lib/minecraft";
import { adjustWallet, InsufficientFundsError } from "@/lib/wallet";
import { allocatePorts, loadServer, powerServer, provisionServer, provisioningReady, subdomainAvailable } from "@/lib/servers";
import { installModrinth } from "@/lib/modrinth";
import { liveUsedPorts } from "@/lib/port-scan";
import { checkPortChoice, type PortCheckResult, type PortEdition } from "@/lib/port-choice";
import { portPoolConfig } from "@/lib/ports";
import { checkServerSlug, type SlugCheck } from "@/lib/server-slug-check";
import { slugFromName } from "@/lib/server-slug";
import { getPackages, getPlanConfig } from "@/lib/plan-config-server";
import { SOFTWARE_KEYS } from "@/lib/plan-config";
import { resolveOrderSpec, sliderEnabled } from "@/lib/packages";
import { quoteBuilder } from "@/lib/builder-limits";
import { SOFTWARE_CARDS } from "@/lib/plan-software";
import { orderVersionProblem } from "@/lib/order-version";
import { isVersionAllowed } from "@/lib/version-catalog";
import { autoJavaVersion } from "@/lib/java";
import { syncDnsBounded } from "@/lib/dns";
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

/** Ports already taken: database rows plus anything bound live (Docker / Crafty). */
async function usedPorts(db: Pick<typeof prisma, "server"> = prisma) {
  const rows = await db.server.findMany({ where: { port: { not: null } }, select: { port: true, bedrockPort: true } });
  const live = await liveUsedPorts().catch(() => ({ tcp: [] as number[], udp: [] as number[] }));
  return { tcp: [...rows.map((r) => r.port!), ...live.tcp], udp: [...rows.filter((r) => r.bedrockPort).map((r) => r.bedrockPort!), ...live.udp] };
}

/** Live check for the wizard's port field: Available / In use / Out of range (Java 25600-25699 TCP, Bedrock 19160-19259 UDP). */
export async function checkPort(edition: PortEdition, port: number): Promise<PortCheckResult> {
  // Anonymous visitors configure freely: answer with a typed result, never a redirect (a redirect inside a server action navigates the client away).
  const user = await requireUser().catch(() => null);
  if (!user) return { state: "auth_required", message: "Sign in to deploy to confirm this port", javaPort: null, bedrockPort: null };
  if (edition !== "JAVA" && edition !== "BEDROCK") {
    return { state: "out_of_range", message: "Choose Java (TCP) or Bedrock (UDP) first", javaPort: null, bedrockPort: null };
  }
  return checkPortChoice({ edition, port: Number(port) }, portPoolConfig(), await usedPorts());
}

/** Live check for the wizard's server-name field: the name becomes the permanent folder / container key. */
export async function checkServerName(name: string): Promise<SlugCheck> {
  const user = await requireUser().catch(() => null);
  return checkServerSlug(String(name ?? "").slice(0, 80), { ownerId: user?.id ?? null });
}

class PromoUnavailableError extends Error {
  constructor(message: string) {
    super(message);
  }
}

class SlugTakenError extends Error {
  constructor() {
    super("That server name was just taken, please pick another.");
  }
}

async function findPromo(code: string, userId: string | null): Promise<{ promo: (PromoLike & { id: string; maxUses: number | null }) | null; error?: string }> {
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
  return { promo: { id: promo.id, type: promo.type, value: promo.value, code: promo.code, maxUses: promo.maxUses } };
}

export async function validatePromo(code: string): Promise<ActionResult<{ type: "PERCENT" | "FIXED"; value: number; code: string }>> {
  const user = await requireUser().catch(() => null);
  const { promo, error } = await findPromo(code, user?.id ?? null);
  if (!promo) return fail(error ?? "Invalid code");
  return ok({ type: promo.type, value: promo.value, code: promo.code! });
}

const orderSchema = z.object({
  name: z.string().trim().min(3, "Server name must be at least 3 characters").max(40),
  /** RAM for a custom build; validated and clamped by quoteBuilder (never trusted as a price or spec) */
  ramGb: z.unknown().optional(),
  /** Custom build extras (extra vCPU, disk, ports, backups, databases, player slots): validated and capped by quoteBuilder */
  extras: z.unknown().optional(),
  /** Package purchase: only the id is trusted — price, RAM, vCPU, players and storage are loaded from the database */
  packageId: z.string().optional().nullable(),
  software: z.enum(SOFTWARE_KEYS),
  version: z.string().min(1),
  presetId: z.string().optional().nullable(),
  addressMode: z.enum(["shared", "subdomain"]),
  subdomain: z.string().optional(),
  /** Optional preferred port (Java TCP, or Bedrock UDP for native Bedrock software); empty = next free port */
  port: z.number().int().optional().nullable(),
  promoCode: z.string().optional(),
});

export type OrderInput = z.input<typeof orderSchema>;

/** Customers only ever see a neutral message; the technical reason (which names the backend) goes to the server log. */
async function nodeProvisioningProblem(node: Node): Promise<string | null> {
  const r = await provisioningReady(node);
  if (r.ok) return null;
  console.warn(`[order] provisioning not ready on node ${node.name}: ${r.reason}`);
  return PROVISIONING_OFFLINE;
}


const PROVISIONING_OFFLINE = "Server provisioning isn't connected yet, please try again later";

function capacityProblem(cap: Awaited<ReturnType<typeof getCapacity>>, ramGb: number): string | null {
  if (cap.diskPaused) return "New orders are paused for a few minutes while we free up storage on the host. Join the waitlist and we'll email you.";
  if (cap.ramPaused) return "New orders are paused briefly while the host frees up memory. Join the waitlist and we'll email you.";
  if (cap.spots.remaining < 1) return fullSpotsMessage(cap.spots);
  if (cap.remainingSlots < 1) return "Out of stock, no server slots are available right now. Join the waitlist and we'll email you.";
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

    // The name becomes the permanent slug (folder customer_<slug>, container driftpvp_customer_<slug>).
    const slugCheck = slugFromName(o.name);
    if (slugCheck.error) return fail(slugCheck.error);
    const slug = slugCheck.slug;
    const slugAvail = await checkServerSlug(o.name, { ownerId: user.id });
    if (!slugAvail.available) return fail(slugAvail.reason ?? "That server name is not available");

    // Software / version validation (allowed list comes from the admin-managed config)
    if (!cfg.allowedSoftware.includes(o.software)) return fail("That software isn't available right now");
    const card = SOFTWARE_CARDS[o.software];
    const software: Software = card.software;
    const edition: Edition = SOFTWARE_INFO[software].edition;

    // Resources & price are ALWAYS recomputed here from the database (package row or the slider formula). The client only
    // names a package id, or the RAM and extra quantities it wants; those are validated and capped below.
    // Free node capacity comes first: the builder clamps RAM to what the pool can still sell.
    const pre = await getCapacity();
    const packages = cfg.packageMode === "SLIDER_ONLY" ? [] : await getPackages();
    const hasExtras = typeof o.extras === "object" && o.extras !== null && Object.values(o.extras).some((v) => v !== 0 && v !== null && v !== undefined && v !== "");
    let base: { packageId: string | null; ramGb: number; cpuCores: number; storageGb: number; maxPlayers: number; backupSlots: number; databases: number; monthlyMinor: number };
    let baseAmount: number;
    const builderLines: { label: string; amount: number }[] = [];
    if (o.packageId) {
      if (hasExtras) return fail("Extras are only available on custom builds");
      const resolved = resolveOrderSpec({ packageId: o.packageId, ramGb: 0 }, packages, cfg);
      if (!resolved.ok) return fail(resolved.error);
      base = { ...resolved.spec, databases: 1 };
      baseAmount = base.monthlyMinor;
    } else {
      if (!sliderEnabled(cfg.packageMode)) return fail("Choose one of the available packages");
      const bq = quoteBuilder(cfg, { ramGb: o.ramGb, extras: o.extras }, { isAdmin: user.role === "ADMIN", availableRamGb: pre.remainingRamGb });
      if (!bq.ok) return fail(bq.error);
      if (bq.extras.ports > 0) return fail("Extra ports aren't available yet. Every server includes one dedicated port.");
      const s = bq.spec;
      base = { packageId: null, ramGb: s.ramGb, cpuCores: s.cpuCores, storageGb: s.storageGb, maxPlayers: s.maxPlayers, backupSlots: s.backupSlots, databases: s.databases, monthlyMinor: bq.monthlyMinor };
      baseAmount = bq.lines[0].amount;
      for (const l of bq.lines.slice(1)) if (l.amount > 0) builderLines.push({ label: l.label, amount: l.amount });
    }
    const spec = { ramGb: base.ramGb, cpuCores: base.cpuCores, storageGb: base.storageGb, databases: base.databases, backupSlots: base.backupSlots };
    const baseLine = { label: `${spec.ramGb} GB RAM · ${spec.cpuCores} vCPU · ${base.maxPlayers} players · ${spec.storageGb} GB NVMe`, amount: baseAmount };

    // The custom subdomain fee comes only from CustomPlanConfig (default 0 = free)
    let subdomain: string | null = null;
    const extraLines: { label: string; amount: number }[] = [...builderLines];
    if (o.addressMode === "subdomain") {
      subdomain = (o.subdomain ?? "").trim().toLowerCase();
      const avail = await subdomainAvailable(subdomain);
      if (!avail.available) return fail(`Subdomain: ${avail.reason}`);
      const fee = cfg.customSubdomainPriceQar * 100;
      if (fee > 0) extraLines.push({ label: "Custom subdomain", amount: fee });
    }

    // Promo
    const { promo, error: promoError } = await findPromo(o.promoCode ?? "", user.id);
    if (o.promoCode && !promo) return fail(promoError ?? "Invalid promo code");

    const quote = computeQuote(baseLine, extraLines, promo);
    const { maxOrderAmount } = effectiveLimits(user, settings);
    if (maxOrderAmount !== null && quote.total > maxOrderAmount) {
      return fail(`This order (${formatMoney(quote.total, settings.currency)}) is above the maximum allowed order of ${formatMoney(maxOrderAmount, settings.currency)}. Pick a smaller plan or contact support.`);
    }
    const monthly = quote.subtotal; // renewals are billed at the undiscounted price
    const preset = o.presetId ? await prisma.serverPreset.findUnique({ where: { id: o.presetId } }) : null;
    if (o.presetId && (!preset || !preset.active)) return fail("That preset is no longer available");
    if (preset && preset.software !== software) return fail("That preset needs different software, pick the matching software card");
    const versionProblem = await orderVersionProblem(o.software, o.version, isVersionAllowed, preset?.javaVersion);
    if (versionProblem) return fail(versionProblem);

    // Pre-flight (outside the transaction): choose the node, make sure we can really provision there, and
    // collect ports that are bound live outside the database so the allocator never hands them out.
    const preProblem = capacityProblem(pre, spec.ramGb);
    if (preProblem) return fail(preProblem);
    const allNodes = await prisma.node.findMany();
    // EXTERNAL nodes are listing-only; CRAFTY nodes belong to the owner's own network and never take customer orders.
    const isOrderable = (n: Node) => n.provisioner !== "EXTERNAL" && n.provisioner !== "CRAFTY";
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
          if (!nodeCap) throw new Error("Capacity changed while ordering, please try again.");
          const node = preNode;
          let preferredJava: number | undefined;
          // Any port the client sent is validated, including 0 or a negative number (only an absent port means "next free").
          if (o.port !== undefined && o.port !== null) {
            const c = checkPortChoice({ edition: edition === "BEDROCK" ? "BEDROCK" : "JAVA", port: o.port }, portPoolConfig(), await usedPorts(tx));
            if (c.state !== "available") throw new Error(`Port ${o.port}: ${c.message}`);
            preferredJava = c.javaPort ?? undefined;
          }
          const { port, bedrockPort } = await allocatePorts(tx, node.id, preferredJava, liveUsed);
          if (preferredJava !== undefined && port !== preferredJava) throw new Error(`Port ${o.port} is not available on this node, pick another.`);
          if (await tx.server.findFirst({ where: { slug }, select: { id: true } })) throw new SlugTakenError();
          const server = await tx.server.create({
            data: {
              name: o.name,
              slug,
              ownerId: user.id,
              nodeId: node.id,
              presetId: preset?.id ?? null,
              status: "INSTALLING",
              edition,
              software,
              bedrockEnabled: card.bedrockEnabled,
              version: o.version,
              ...spec,
              planId: base.packageId,
              vcpuCount: base.cpuCores,
              maxPlayers: base.maxPlayers,
              numericIp: node.publicIp,
              port,
              bedrockPort,
              subdomain,
              javaVersion: preset?.javaVersion ?? autoJavaVersion(o.version, software),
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
                  ...quote.lines.map((l) => ({ label: `${l.label}, ${o.name} (30 days)`, amount: l.amount })),
                  ...(quote.discount ? [{ label: `Promo ${promo?.code ?? ""}`, amount: -quote.discount }] : []),
                ],
              },
            });
          }
          if (promo) {
            // Re-checked inside the serializable transaction: a parallel order can't redeem the same code twice or exceed maxUses.
            if (await tx.promoRedemption.findFirst({ where: { promoId: promo.id, userId: user.id }, select: { id: true } })) throw new PromoUnavailableError("You have already used this promo code");
            const claimed = await tx.promoCode.updateMany({
              where: { id: promo.id, active: true, ...(promo.maxUses !== null ? { uses: { lt: promo.maxUses } } : {}) },
              data: { uses: { increment: 1 } },
            });
            if (claimed.count !== 1) throw new PromoUnavailableError("This promo code has reached its usage limit");
            await tx.promoRedemption.create({ data: { promoId: promo.id, userId: user.id, serverId: server.id, discount: quote.discount } });
          }
          await audit(user.id, "server.create", { type: "server", id: server.id }, { total: quote.total, ramGb: spec.ramGb, vcpu: base.cpuCores, maxPlayers: base.maxPlayers, packageId: base.packageId, node: node.name }, tx);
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
        if (err instanceof InsufficientFundsError) return fail("Insufficient balance, add funds from the Wallet page.");
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034" && attempt < 2) continue;
        if (err instanceof SlugTakenError || err instanceof PromoUnavailableError) return fail(err.message);
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          if (JSON.stringify(err.meta?.target ?? "").includes("slug")) return fail("That server name was just taken, please pick another.");
          return fail("That subdomain or port was just taken, please try again.");
        }
        throw err;
      }
    }

    if (card.bedrockEnabled) void provisionWithGeyser(server.id);
    else void provisionServer(server.id).catch(() => undefined);
    // Sync Cloudflare now (bounded) so the panel shows the final DNS state on first load; checkout never hangs on it.
    if (subdomain) {
      await syncDnsBounded(server.id);
    }
    void notifyReferral(server.referral);
    void syncDiscordRole(user.id);
    void notifyDiscord("order", "🛒 New server order", `**${user.name ?? user.email}** ordered **${o.name}**`, [
      { name: "Total", value: formatMoney(quote.total, settings.currency), inline: true },
      { name: "Resources", value: `${spec.ramGb} GB · ${spec.cpuCores} vCPU · ${spec.storageGb} GB`, inline: true },
      { name: "Software", value: `${card.bedrockEnabled ? "Paper + Geyser" : SOFTWARE_INFO[software].label} ${o.version}`, inline: true },
      { name: "Address", value: subdomain ? `${subdomain}.${settings.domainSuffix}` : `${server.numericIp}:${server.port}` },
    ]);
    return ok({ serverId: server.id }, "Server ordered, installing now!");
  });
}
