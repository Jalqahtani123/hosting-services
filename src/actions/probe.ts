"use server";

import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { getServerAccess } from "@/lib/access";
import { buildJoinability, probeCooldownMs, type JoinabilityResult } from "@/lib/joinability";
import { runProbe } from "@/lib/joinability-probe";
import { DEFAULT_PUBLIC_IP } from "@/lib/node-ip";
import { scrubInternalMessage } from "@/lib/customer-safe";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

const lastProbe = new Map<string, number>();

/**
 * One-click "Test connection". Probes ONLY this server's stored ip:port and its own subdomain — never caller-supplied hosts.
 * Allowed for the owner, panel sub-users and staff who may open the panel; at most one probe per 5 s per server.
 */
export async function probeJoinability(serverId: string): Promise<ActionResult<JoinabilityResult>> {
  return safe(async () => {
    const user = await requireUser();
    const access = await getServerAccess(serverId, user);
    if (!access) return fail("Server not found");
    const { server, perms } = access;
    if (server.status === "SUSPENDED" && !perms.staff) return fail("This server is suspended");
    const now = Date.now();
    const wait = probeCooldownMs(lastProbe.get(serverId), now);
    if (wait > 0) return fail(`Please wait ${Math.ceil(wait / 1000)}s before testing again`);
    lastProbe.set(serverId, now);
    if (lastProbe.size > 5000) for (const [k, t] of lastProbe) if (now - t > 60_000) lastProbe.delete(k);

    const [node, settings] = await Promise.all([
      server.nodeId ? prisma.node.findUnique({ where: { id: server.nodeId }, select: { publicIp: true } }) : Promise.resolve(null),
      prisma.siteSettings.findUnique({ where: { id: "default" }, select: { domainSuffix: true } }),
    ]);
    const ip = server.numericIp ?? node?.publicIp ?? process.env.PUBLIC_IP?.trim() ?? DEFAULT_PUBLIC_IP;
    const fqdn = server.subdomain && settings ? `${server.subdomain}.${settings.domainSuffix}`.toLowerCase() : null;
    const raw = await runProbe({ edition: server.edition, ip: server.port === null ? null : ip, port: server.port, fqdn });
    const result = buildJoinability(raw, { showAddress: perms.seeNetwork });
    // Customer-facing output never carries internal hosts / backend names (staff keep the detail).
    if (!perms.staff) result.items = result.items.map((i) => ({ ...i, detail: perms.seeNetwork ? i.detail.replace(/crafty( controller)?/gi, "the game host") : scrubInternalMessage(i.detail) }));
    return ok(result);
  });
}
