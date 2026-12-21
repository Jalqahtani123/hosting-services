import "server-only";
import { Prisma, type Edition, type Node, type User } from "@prisma/client";
import { prisma } from "./prisma";
import { getCapacity } from "./capacity";
import { pickNode } from "./capacity-math";
import { getPlanConfig } from "./plan-config-server";
import { monthlyPriceMinor } from "./plan-config";
import { SOFTWARE_INFO } from "./minecraft";
import { allocatePorts, loadServer, powerServer, provisionServer, provisioningReady } from "./servers";
import { installModrinth } from "./modrinth";
import { liveUsedPorts } from "./port-scan";
import { checkServerSlug } from "./server-slug-check";
import { slugFromName } from "./server-slug";
import { syncDiscordRole } from "./discord-roles";
import { adjustWallet, InsufficientFundsError } from "./wallet";
import { audit } from "./audit";
import { notifyUser } from "./notify";
import { TRIAL_EXPIRED_REASON, trialEndsAtFor, trialServerSchema, trialSoftwareSpec, trialVersions, type TrialServerInput } from "./trial";
import { BILLING_PERIOD_DAYS } from "./lifecycle";

export type TrialResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string; status?: number };
/** An intentional, admin-readable denial inside the create transaction; any other error is unexpected and never shown verbatim. */
export class TrialUserError extends Error {}
const deny = (error: string, status?: number): { ok: false; error: string; status?: number } => ({ ok: false, error, status });

/** Only the single ADMIN may grant custom / trial servers; staff always get 403. */
export function assertTrialAdmin(actor: Pick<User, "role"> | null | undefined) {
  return actor?.role === "ADMIN" ? null : deny("Forbidden: only the admin can create custom or trial servers", 403);
}

/** Geyser crossplay: install without starting, add Geyser + Floodgate, then boot once. */
async function provisionWithGeyser(serverId: string) {
  try {
    await provisionServer(serverId, { start: false });
    try {
      const server = await loadServer(serverId);
      for (const slug of ["geyser", "floodgate"]) await installModrinth(server, slug);
    } catch (err) {
      console.error(`[trial] Geyser install failed for ${serverId}`, err);
    }
    await powerServer(serverId, "start");
  } catch (err) {
    console.error(`[trial] provisioning ${serverId} failed`, err);
  }
}

/**
 * Provisions a real server for another user at 0 QAR through the same path as checkout:
 * no wallet debit, ports from the customer pool only, RAM deducted from the shared pool.
 */
export async function createTrialServer(actor: User, input: TrialServerInput): Promise<TrialResult<{ serverId: string }>> {
  const forbidden = assertTrialAdmin(actor);
  if (forbidden) return forbidden;
  const parsed = trialServerSchema.safeParse(input);
  if (!parsed.success) return deny(parsed.error.issues[0].message);
  const o = parsed.data;
  if (!trialVersions(o.software).includes(o.version)) return deny("Unsupported version for this software");
  const owner = await prisma.user.findUnique({ where: { id: o.ownerId }, select: { id: true, email: true, name: true, role: true } });
  if (!owner) return deny("User not found");

  const { slug, error: slugError } = slugFromName(o.name);
  if (slugError) return deny(slugError);
  const avail = await checkServerSlug(o.name, { ownerId: owner.id });
  if (!avail.available) return deny(avail.reason ?? "That server name is not available");

  const { software, bedrockEnabled } = trialSoftwareSpec(o.software);
  const edition: Edition = SOFTWARE_INFO[software].edition;
  const cfg = await getPlanConfig();
  const renewalMinor = o.renewalMinor ?? monthlyPriceMinor(o.ramGb, cfg);

  const problem = (cap: Awaited<ReturnType<typeof getCapacity>>) =>
    cap.diskPaused || cap.ramPaused
      ? "The host is low on disk or memory right now, try again in a few minutes."
      : cap.remainingSlots < 1
        ? "Out of stock, no server slots are available."
        : o.ramGb > cap.remainingRamGb
          ? `Not enough RAM in the pool: ${o.ramGb} GB requested, only ${cap.remainingRamGb} GB free.`
          : null;

  const pre = await getCapacity();
  const preProblem = problem(pre);
  if (preProblem) return deny(preProblem);
  const allNodes = await prisma.node.findMany();
  const orderable = new Set(allNodes.filter((n: Node) => n.provisioner !== "EXTERNAL" && n.provisioner !== "CRAFTY").map((n) => n.id));
  const preNodeCap = pickNode(pre.nodes.filter((n) => orderable.has(n.id)), o.ramGb);
  if (!preNodeCap) return deny("No node has enough free capacity for this server.");
  const node = allNodes.find((n) => n.id === preNodeCap.id)!;
  const ready = await provisioningReady(node);
  if (!ready.ok) {
    console.warn(`[trial] provisioning not ready on node ${node.name}: ${ready.reason}`);
    return deny("Server provisioning isn't connected yet, please try again later");
  }
  const liveUsed = await liveUsedPorts().catch(() => ({ tcp: [] as number[], udp: [] as number[] }));

  const now = new Date();
  const trialEndsAt = o.freeTrial ? trialEndsAtFor(now, o.durationDays) : null;
  const expiresAt = o.freeTrial ? trialEndsAt : new Date(now.getTime() + BILLING_PERIOD_DAYS * 86_400_000);

  const run = () =>
    prisma.$transaction(
      async (tx) => {
        const cap = await getCapacity(tx);
        const p = problem(cap);
        if (p) throw new TrialUserError(p);
        if (!pickNode(cap.nodes.filter((n) => n.id === node.id), o.ramGb)) throw new TrialUserError("Capacity changed while creating, please try again.");
        const { port, bedrockPort } = await allocatePorts(tx, node.id, undefined, liveUsed).catch((e: unknown) => {
          // Only allocatePorts' own plain-text pool messages are shown; anything else (ORM, driver errors) stays unexpected.
          throw e instanceof Error && /has no ports inside the customer pool|No free customer ports left/.test(e.message) ? new TrialUserError(e.message) : e;
        });
        if (await tx.server.findFirst({ where: { slug }, select: { id: true } })) throw new TrialUserError("That server name was just taken, please pick another.");
        const server = await tx.server.create({
          data: {
            name: o.name,
            slug,
            ownerId: owner.id,
            nodeId: node.id,
            status: "INSTALLING",
            edition,
            software,
            bedrockEnabled,
            version: o.version,
            ramGb: o.ramGb,
            cpuCores: o.vcpu,
            vcpuCount: o.vcpu,
            storageGb: o.diskGb,
            backupSlots: o.backupSlots,
            maxPlayers: o.maxPlayers,
            databases: 1,
            numericIp: node.publicIp,
            port,
            bedrockPort,
            desiredRunning: true,
            provisioner: node.provisioner,
            monthlyPrice: renewalMinor,
            expiresAt,
            isTrial: o.freeTrial,
            trialLabel: o.freeTrial ? o.label || null : null,
            trialEndsAt,
            jvmPreset: o.ramGb >= 8 ? "ZGC" : "AIKAR",
          },
        });
        await audit(
          actor.id,
          "server.trial_create",
          { type: "server", id: server.id },
          { owner: owner.email, ramGb: o.ramGb, vcpu: o.vcpu, diskGb: o.diskGb, backupSlots: o.backupSlots, maxPlayers: o.maxPlayers, freeTrial: o.freeTrial, label: o.label || null, durationDays: o.freeTrial ? o.durationDays : null, charged: 0, node: node.name, port, bedrockPort },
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
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034" && attempt < 2) continue;
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return deny("That server name or port was just taken, please try again.");
      if (err instanceof TrialUserError) return deny(err.message);
      console.error("[trial] create failed", err);
      return deny("Could not create the server right now, please try again.", 500);
    }
  }
  if (bedrockEnabled) void provisionWithGeyser(server.id);
  else void provisionServer(server.id).catch(() => undefined);
  void syncDiscordRole(owner.id);
  if (o.freeTrial) {
    await notifyUser(owner.id, {
      title: "Your free trial server is ready",
      body: trialEndsAt ? `Enjoy ${o.name}! It is free until the trial ends, then it is paused (nothing is deleted) and you can keep it any time.` : `Enjoy ${o.name}, it is on the house.`,
      level: "success",
      link: `/dashboard/servers/${server.id}`,
      serverId: server.id,
    }).catch(() => undefined);
  }
  return { ok: true, data: { serverId: server.id } };
}

/** Owner converts a trial into a paid server: one wallet debit at the renewal price, trial fields cleared, back online-ready. */
export async function convertTrialServer(userId: string, serverId: string, now = new Date()): Promise<TrialResult<{ price: number }>> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const server = await tx.server.findFirst({ where: { id: serverId, ownerId: userId } });
          if (!server) return deny("Server not found", 404);
          if (!server.isTrial) return deny("This server is already a paid server");
          if (["TERMINATED", "ARCHIVED"].includes(server.status) || server.billingState === "DELETED") return deny("This server was removed and can't be kept");
          if (server.status === "SUSPENDED" && server.suspendedReason !== TRIAL_EXPIRED_REASON) return deny("This server is suspended, please contact support", 403);
          if (server.monthlyPrice <= 0) return deny("No renewal price is set for this server, please contact support");
          const walletTx = await adjustWallet(tx, { userId, amount: -server.monthlyPrice, type: "RENEWAL", note: `Kept after free trial: ${server.name}`, serverId: server.id, actorId: userId });
          await tx.walletTransaction.update({ where: { id: walletTx.id }, data: { details: [{ label: `Keep server, ${server.name} (${server.ramGb} GB, ${BILLING_PERIOD_DAYS} days)`, amount: server.monthlyPrice }] } });
          await tx.server.update({
            where: { id: server.id },
            data: {
              isTrial: false,
              trialEndsAt: null,
              trialConvertedAt: now,
              billingState: "ACTIVE",
              graceEndsAt: null,
              graceNotifiedAt: null,
              expiresAt: new Date(now.getTime() + BILLING_PERIOD_DAYS * 86_400_000),
              autoRenew: true,
              ...(server.status === "SUSPENDED" && server.suspendedReason === TRIAL_EXPIRED_REASON ? { status: "STOPPED", suspendedReason: null } : {}),
            },
          });
          await audit(userId, "server.trial_convert", { type: "server", id: server.id }, { price: server.monthlyPrice }, tx);
          return { ok: true, data: { price: server.monthlyPrice } } as TrialResult<{ price: number }>;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (err) {
      if (err instanceof InsufficientFundsError) return deny("Insufficient wallet balance, top up your wallet to keep this server.", 402);
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034" && attempt < 2) continue;
      throw err;
    }
  }
}
