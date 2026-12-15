"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertServerPerm } from "@/lib/access";
import { audit } from "@/lib/audit";
import { logActivity } from "@/lib/activity";
import { syncDnsBounded } from "@/lib/dns";
import { subdomainAvailable } from "@/lib/servers";
import { describeRetry, normalizeSubdomainInput, RENAME_LIMIT, RENAME_WINDOW_MS, renameQuota } from "@/lib/subdomain-rules";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

export type DomainCheck = { available: boolean; reason?: string; current?: boolean };

/** Live availability for the panel Domain card: same rules as checkout, but the server's own current name counts as free. */
export async function checkServerSubdomain(serverId: string, name: string): Promise<DomainCheck> {
  try {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "settings");
    const clean = normalizeSubdomainInput(name.trim());
    if (server.subdomain && clean === server.subdomain) return { available: true, current: true };
    return await subdomainAvailable(clean, serverId);
  } catch (err) {
    return { available: false, reason: err instanceof Error ? err.message : "Could not check right now" };
  }
}

/**
 * Chooses / renames the server's <name>.<domain>. Owner (or a panel "settings" permission), rate-limited to
 * RENAME_LIMIT per rolling 24 h per server. Marks DNS PENDING, then syncs A + SRV with a ~6 s cap.
 */
export async function setServerSubdomain(serverId: string, input: string): Promise<ActionResult<{ subdomain: string; dnsStatus: string | null }>> {
  return safe(async () => {
    const user = await requireUser();
    const { server, perms } = await assertServerPerm(serverId, user, "settings");
    // Subdomain edits stay with the owner and the Admin — staff never change a customer's domain.
    if (perms.staff && user.role !== "ADMIN") return fail("Only the owner or an admin can change the domain");
    const name = normalizeSubdomainInput(input.trim());
    if (name === server.subdomain) return ok({ subdomain: name, dnsStatus: server.dnsStatus }, "That's already your domain");
    const avail = await subdomainAvailable(name, serverId);
    if (!avail.available) return fail(avail.reason ?? "That name is not available");

    if (!server.subdomain && user.role !== "ADMIN") {
      const cfg = await prisma.customPlanConfig.findUnique({ where: { id: "default" } });
      if ((cfg?.customSubdomainPriceQar ?? 0) > 0) return fail("A custom domain is a paid add-on — please contact support to add it to this server.");
    }

    const now = Date.now();
    if (user.role !== "ADMIN") {
      const prior = await prisma.auditLog.findMany({
        where: { action: "server.subdomain", targetType: "server", targetId: serverId, createdAt: { gte: new Date(now - RENAME_WINDOW_MS) } },
        select: { createdAt: true },
      });
      const q = renameQuota(prior.map((p) => p.createdAt.getTime()), now);
      if (!q.allowed) return fail(`You can change the domain ${RENAME_LIMIT} times per 24 hours. Try again in ${describeRetry(q.retryAt!, now)}.`);
    }

    try {
      await prisma.server.update({ where: { id: serverId }, data: { subdomain: name } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return fail("Already taken.");
      throw err;
    }
    await audit(user.id, "server.subdomain", { type: "server", id: serverId }, { from: server.subdomain, to: name });
    await logActivity(serverId, user.id, "server.subdomain", name);
    // PENDING first, then A + SRV upsert (the stored record ids are re-pointed at the new name, so the old name stops resolving).
    await syncDnsBounded(serverId);
    const after = await prisma.server.findUnique({ where: { id: serverId }, select: { dnsStatus: true, dnsError: true } });
    revalidatePath(`/dashboard/servers/${serverId}`);
    const status = after?.dnsStatus ?? null;
    const message =
      status === "ACTIVE" ? "Domain updated — DNS is live" :
      status === "PENDING" ? "Domain saved — DNS is syncing, use the IP:port meanwhile" :
      status === "ERROR" ? "Domain saved, but DNS update failed — it will be retried; use the IP:port meanwhile" :
      "Domain saved — DNS automation is off, players use the IP:port";
    return ok({ subdomain: name, dnsStatus: status }, message);
  });
}
