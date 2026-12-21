import "server-only";
import { Prisma, type Edition, type Node, type User } from "@prisma/client";
import { prisma } from "./prisma";
import { getCapacity } from "./capacity";
import { pickNode } from "./capacity-math";
import { getPackages, getPlanConfig } from "./plan-config-server";
import { SOFTWARE_INFO } from "./minecraft";
import { SOFTWARE_CARDS } from "./plan-software";
import { allocatePorts, loadServer, powerServer, provisionServer, provisioningReady, subdomainAvailable } from "./servers";
import { installModrinth } from "./modrinth";
import { liveUsedPorts } from "./port-scan";
import { checkServerSlug } from "./server-slug-check";
import { slugFromName } from "./server-slug";
import { syncDnsBounded } from "./dns";
import { syncDiscordRole } from "./discord-roles";
import { adjustWallet, InsufficientFundsError } from "./wallet";
import { audit } from "./audit";
import { notifyUser } from "./notify";
import { getSettings } from "./settings";
import { formatMoney } from "./money";
import { autoJavaVersion } from "./java";
import { BILLING_PERIOD_DAYS } from "./lifecycle";
import { billingTerms, deployForbidden, deploySchema, fundsShortfall, resolveDeploySpec, softwareProblem, type DeployInput } from "./admin-deploy";

export type DeployResult = { ok: true; data: { serverId: string } } | { ok: false; error: string; status?: number };
/** An intentional, admin-readable denial inside the transaction; anything else is unexpected and never shown verbatim. */
class DeployUserError extends Error {}
const deny = (error: string, status?: number): { ok: false; error: string; status?: number } => ({ ok: false, error, status });

/** Geyser crossplay: install without starting, add Geyser + Floodgate, then boot once. */
async function provisionWithGeyser(serverId: string) {
  try {
    await provisionServer(serverId, { start: false });
    try {
      const server = await loadServer(serverId);
      for (const slug of ["geyser", "floodgate"]) await installModrinth(server, slug);
    } catch (err) {
      console.error(`[admin-deploy] Geyser install failed for ${serverId}`, err);
    }
    await powerServer(serverId, "start");
  } catch (err) {
    console.error(`[admin-deploy] provisioning ${serverId} failed`, err);
  }
}

/**
 * Deploys a real server for a customer through the same path as checkout and trials: node pick, allocatePorts (customer pool only),
 * provisionServer, DNS sync. Price is recomputed here; CHARGE_WALLET debits the customer in the same serializable transaction as the
 * server row, so a failure leaves nothing behind.
 */
export async function deployServerForCustomer(actor: Pick<User, "id" | "role">, input: DeployInput): Promise<DeployResult> {
  const forbidden = deployForbidden(actor.role);
  if (forbidden) return deny(forbidden.error, forbidden.status);
  const parsed = deploySchema.safeParse(input);
  if (!parsed.success) return deny(parsed.error.issues[0].message);
  const o = parsed.data;

  const owner = await prisma.user.findUnique({ where: { id: o.ownerId }, select: { id: true, email: true, name: true, walletBalance: true } });
  if (!owner) return deny("Customer not found");

  const cfg = await getPlanConfig();
  const swProblem = softwareProblem(o.software, o.version, cfg);
  if (swProblem) return deny(swProblem);
  const resolved = resolveDeploySpec(o, o.planId ? await getPackages({ includeHidden: true }) : [], cfg);
  if (!resolved.ok) return deny(resolved.error);
  const spec = resolved.spec;

  const { slug, error: slugError } = slugFromName(o.name);
  if (slugError) return deny(slugError);
  const avail = await checkServerSlug(o.name, { ownerId: owner.id });
  if (!avail.available) return deny(avail.reason ?? "That server name is not available");
  const subdomain = o.subdomain || null;
  if (subdomain) {
    const sub = await subdomainAvailable(subdomain);
    if (!sub.available) return deny(`Subdomain: ${sub.reason}`);
  }

  const settings = await getSettings();
  const now = new Date();
  const terms = billingTerms(o.billingMode, spec.monthlyMinor, { now, periodDays: BILLING_PERIOD_DAYS, graceDays: settings.gracePeriodDays });
  if (fundsShortfall(owner.walletBalance, terms.chargeMinor) > 0) {
    return deny(`Insufficient funds: the customer's wallet has ${formatMoney(owner.walletBalance, settings.currency)} but this server costs ${formatMoney(terms.chargeMinor, settings.currency)}.`, 402);
  }

  const card = SOFTWARE_CARDS[o.software];
  const software = card.software;
  const edition: Edition = SOFTWARE_INFO[software].edition;

  const problem = (cap: Awaited<ReturnType<typeof getCapacity>>) =>
    cap.diskPaused || cap.ramPaused
      ? "The host is low on disk or memory right now, try again in a few minutes."
      : cap.remainingSlots < 1
        ? "Out of stock, no server slots are available."
        : spec.ramGb > cap.remainingRamGb
          ? `Not enough RAM in the pool: ${spec.ramGb} GB requested, only ${cap.remainingRamGb} GB free.`
          : null;

  const pre = await getCapacity();
  const preProblem = problem(pre);
  if (preProblem) return deny(preProblem);
  const allNodes = await prisma.node.findMany();
  const orderable = new Set(allNodes.filter((n: Node) => n.provisioner !== "EXTERNAL" && n.provisioner !== "CRAFTY").map((n) => n.id));
  const preNodeCap = pickNode(pre.nodes.filter((n) => orderable.has(n.id)), spec.ramGb);
  if (!preNodeCap) return deny("No node has enough free capacity for this server.");
  const node = allNodes.find((n) => n.id === preNodeCap.id)!;
  const ready = await provisioningReady(node);
  if (!ready.ok) {
    console.warn(`[admin-deploy] provisioning not ready on node ${node.name}: ${ready.reason}`);
    return deny("Server provisioning isn't connected yet, please try again later");
  }
  const liveUsed = await liveUsedPorts().catch(() => ({ tcp: [] as number[], udp: [] as number[] }));

  const run = () =>
    prisma.$transaction(
      async (tx) => {
        const cap = await getCapacity(tx);
        const p = problem(cap);
        if (p) throw new DeployUserError(p);
        if (!pickNode(cap.nodes.filter((n) => n.id === node.id), spec.ramGb)) throw new DeployUserError("Capacity changed while deploying, please try again.");
        const { port, bedrockPort } = await allocatePorts(tx, node.id, undefined, liveUsed).catch((e: unknown) => {
          throw e instanceof Error && /has no ports inside the customer pool|No free customer ports left/.test(e.message) ? new DeployUserError(e.message) : e;
        });
        if (await tx.server.findFirst({ where: { slug }, select: { id: true } })) throw new DeployUserError("That server name was just taken, please pick another.");
        const server = await tx.server.create({
          data: {
            name: o.name,
            slug,
            ownerId: owner.id,
            nodeId: node.id,
            status: "INSTALLING",
            edition,
            software,
            bedrockEnabled: card.bedrockEnabled,
            version: o.version,
            ramGb: spec.ramGb,
            cpuCores: spec.cpuCores,
            vcpuCount: spec.cpuCores,
            storageGb: spec.storageGb,
            backupSlots: spec.backupSlots,
            maxPlayers: spec.maxPlayers,
            planId: spec.packageId,
            databases: 1,
            numericIp: node.publicIp,
            port,
            bedrockPort,
            subdomain,
            javaVersion: autoJavaVersion(o.version, software),
            desiredRunning: true,
            provisioner: node.provisioner,
            monthlyPrice: terms.monthlyPrice,
            expiresAt: terms.expiresAt,
            billingState: terms.billingState,
            graceEndsAt: terms.graceEndsAt,
            graceNotifiedAt: terms.billingState === "GRACE_PERIOD" ? now : null,
            autoRenew: terms.autoRenew,
            jvmPreset: spec.ramGb >= 8 ? "ZGC" : "AIKAR",
          },
        });
        if (terms.chargeMinor > 0) {
          const walletTx = await adjustWallet(tx, {
            userId: owner.id,
            amount: -terms.chargeMinor,
            type: "SERVER_PURCHASE",
            note: `Server deployed by staff: ${o.name} (${spec.ramGb} GB, ${spec.cpuCores} vCPU, ${spec.storageGb} GB)`,
            serverId: server.id,
            actorId: actor.id,
          });
          await tx.walletTransaction.update({ where: { id: walletTx.id }, data: { details: [{ label: `${spec.ramGb} GB RAM · ${spec.cpuCores} vCPU · ${spec.storageGb} GB NVMe, ${o.name} (${BILLING_PERIOD_DAYS} days)`, amount: terms.chargeMinor }] } });
        }
        await audit(
          actor.id,
          "server.admin_deploy",
          { type: "server", id: server.id },
          { owner: owner.email, billingMode: o.billingMode, charged: terms.chargeMinor, monthlyPrice: terms.monthlyPrice, packageId: spec.packageId, ramGb: spec.ramGb, vcpu: spec.cpuCores, diskGb: spec.storageGb, software: o.software, version: o.version, note: o.note || null, node: node.name, port, bedrockPort },
          tx,
        );
        return server;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

  let server;
  for (let attempt = 0; ; attempt++) {
    try {
      server = await run();
      break;
    } catch (err) {
      if (err instanceof InsufficientFundsError) return deny("Insufficient funds: the customer's wallet no longer covers this server, nothing was created.", 402);
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034" && attempt < 2) continue;
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return deny("That server name, subdomain or port was just taken, please try again.");
      if (err instanceof DeployUserError) return deny(err.message);
      console.error("[admin-deploy] create failed", err);
      return deny("Could not deploy the server right now, please try again.", 500);
    }
  }
  if (card.bedrockEnabled) void provisionWithGeyser(server.id);
  else void provisionServer(server.id).catch(() => undefined);
  if (subdomain) await syncDnsBounded(server.id);
  void syncDiscordRole(owner.id);
  const unpaid = terms.billingState === "GRACE_PERIOD";
  await notifyUser(owner.id, {
    title: unpaid ? `Payment needed for ${o.name}` : `Your server ${o.name} is ready`,
    body: unpaid
      ? `We set up ${o.name} for you. Renew it from your wallet (${formatMoney(terms.monthlyPrice, settings.currency)}) before the deadline to keep it.`
      : `${o.name} is being installed and will be online shortly.`,
    level: unpaid ? "warning" : "success",
    link: `/dashboard/servers/${server.id}`,
    serverId: server.id,
  }).catch(() => undefined);
  return { ok: true, data: { serverId: server.id } };
}
