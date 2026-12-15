"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertServerPerm } from "@/lib/access";
import { audit } from "@/lib/audit";
import { logActivity } from "@/lib/activity";
import { bedrockPortFor, isCustomerPort, portPoolConfig } from "@/lib/ports";
import { liveUsedPorts, scanPorts } from "@/lib/port-scan";
import { syncServerDns } from "@/lib/dns";
import { dnsToast } from "@/lib/dns-payload";
import { updateCraftyServerConfig } from "@/lib/crafty";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

const path = (id: string) => `/dashboard/servers/${id}`;

/** Owner / sub-user with settings access / ADMIN may move a server; other staff may not. */
async function assertCanSwitch(serverId: string) {
  const user = await requireUser();
  const access = await assertServerPerm(serverId, user, "settings");
  if (access.perms.staff && user.role !== "ADMIN") throw new Error("Only the owner or an admin can change the port");
  return { user, server: access.server };
}

/** The next ~20 free customer ports (free in the database, Crafty and Docker) for the port switcher. */
export async function listFreeCustomerPorts(serverId: string, limit = 20): Promise<ActionResult<{ current: number | null; ports: number[] }>> {
  return safe(async () => {
    const { server } = await assertCanSwitch(serverId);
    const scan = await scanPorts();
    const tcp = new Set(scan.rows.filter((r) => r.protocol === "tcp").map((r) => r.port));
    const udp = new Set(scan.rows.filter((r) => r.protocol === "udp").map((r) => r.port));
    const { pool } = scan;
    const ports: number[] = [];
    for (let p = pool.start; p <= pool.end && ports.length < Math.min(Math.max(limit, 1), 100); p++) {
      if (p === server.port) continue;
      if (!tcp.has(p) && !udp.has(bedrockPortFor(p, pool.start, pool.bedrockStart))) ports.push(p);
    }
    return ok({ current: server.port, ports });
  });
}

export async function switchServerPort(serverId: string, port: number): Promise<ActionResult<{ port: number; bedrockPort: number; dns: string }>> {
  return safe(async () => {
    const { user, server } = await assertCanSwitch(serverId);
    const pool = portPoolConfig();
    const next = Number(port);
    if (!isCustomerPort(next, pool)) return fail(`Pick a port between ${pool.start} and ${pool.end}`);
    if (server.isExternal) return fail("This server lives outside the hosting pool — ask support to change its port");
    if (next === server.port) return fail("The server already uses that port");
    const bedrock = bedrockPortFor(next, pool.start, pool.bedrockStart);
    const live = await liveUsedPorts();
    if (live.tcp.includes(next) || live.udp.includes(bedrock)) return fail("That port is in use right now — choose another one");

    const previous = { port: server.port, bedrockPort: server.bedrockPort };
    // Claim the port atomically so two customers can never pick the same one.
    await prisma.$transaction(
      async (tx) => {
        const clash = await tx.server.findFirst({
          where: { id: { not: serverId }, status: { notIn: ["TERMINATED", "ARCHIVED"] }, billingState: { not: "DELETED" }, OR: [{ port: next }, { bedrockPort: bedrock }] },
          select: { id: true },
        });
        if (clash) throw new Error("That port was just taken — choose another one");
        await tx.server.update({ where: { id: serverId }, data: { port: next, bedrockPort: bedrock, startupDirty: true } });
      },
      { isolationLevel: "Serializable" },
    );

    if (server.provisioner === "CRAFTY" && server.craftyId) {
      try {
        await updateCraftyServerConfig(server.craftyId, { port: next });
      } catch (err) {
        await prisma.server.update({ where: { id: serverId }, data: { port: previous.port, bedrockPort: previous.bedrockPort } });
        throw err;
      }
    }

    const dns = await syncServerDns(serverId);
    await audit(user.id, "server.port_change", { type: "server", id: serverId }, { from: previous.port, to: next, bedrockPort: bedrock, dns: dns.status });
    await logActivity(serverId, user.id, "server.port", `${previous.port ?? "—"} → ${next}`);
    revalidatePath(path(serverId));
    const message = server.subdomain ? dnsToast(dns.status, "Port", dns.error) : "Port changed — restart the server to apply it";
    return ok({ port: next, bedrockPort: bedrock, dns: dns.status }, message);
  });
}
