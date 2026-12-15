"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Software } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { assertCraftyInScope } from "@/lib/staff-scope";
import { removeServerDns } from "@/lib/dns";
import { CraftyError, craftyAction, getCraftyServer, listCraftyServers, sendCraftyConsoleCommand, type CraftyAction } from "@/lib/crafty";
import { audit } from "@/lib/audit";
import { notifyWaitlist } from "@/lib/lifecycle";
import { toMinor } from "@/lib/money";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

/** Best-effort "Paper 1.21.11" / "paper-1.20.4.jar" → (PAPER, 1.20.4) */
function guessSoftware(version: string): { software: Software; version: string } {
  const v = version.toLowerCase();
  const num = version.match(/\d+\.\d+(?:\.\d+)?/)?.[0] ?? "1.21.11";
  const software: Software = v.includes("purpur")
    ? "PURPUR"
    : v.includes("velocity")
      ? "VELOCITY"
      : v.includes("neoforge")
        ? "NEOFORGE"
        : v.includes("forge")
          ? "FORGE"
          : v.includes("fabric")
            ? "FABRIC"
            : v.includes("bedrock")
              ? "BEDROCK"
              : v.includes("vanilla")
                ? "VANILLA"
                : "PAPER";
  return { software, version: software === "VELOCITY" ? (version.match(/\d+\.\d+\.\d+/)?.[0] ?? "3.4.0") : num };
}

/** Staff see the real Crafty error text (customers never reach these actions). */
async function staffCrafty<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CraftyError) return fail(err.message);
    throw err;
  }
}

export async function craftyPower(craftyId: string, action: CraftyAction): Promise<ActionResult> {
  return safe(() =>
    staffCrafty(async () => {
      const { user } = await requirePermission(action === "kill" ? "canKillServer" : "canControlCraftyServers");
      if (action === "kill") await requirePermission("canControlCraftyServers");
      if (!["start", "stop", "restart", "kill"].includes(action)) return fail("Unknown action");
      await assertCraftyInScope(user, craftyId);
      await craftyAction(craftyId, action);
      await audit(user.id, "crafty.power", { type: "crafty", id: craftyId }, { action });
      return ok(undefined, `${action[0].toUpperCase()}${action.slice(1)} sent to Crafty`);
    }),
  );
}

export async function craftyConsole(craftyId: string, command: string): Promise<ActionResult> {
  return safe(() =>
    staffCrafty(async () => {
      const { user } = await requirePermission("canControlCraftyServers");
      await assertCraftyInScope(user, craftyId);
      const text = command.trim().replace(/^\//, "");
      if (!text || text.length > 500) return fail("Enter a command (max 500 characters)");
      await sendCraftyConsoleCommand(craftyId, text);
      await audit(user.id, "crafty.power", { type: "crafty", id: craftyId }, { console: text.slice(0, 200) });
      return ok(undefined, "Command sent");
    }),
  );
}

/** Point a network showcase card at an owner Crafty server so its player count comes from Crafty. Pass slug=null to unlink. */
export async function linkCraftyToShowcase(craftyId: string, slug: string | null): Promise<ActionResult> {
  return safe(() =>
    staffCrafty(async () => {
      const { user } = await requirePermission("canManageNetworkShowcase");
      const id = craftyId.trim();
      if (!id) return fail("Missing Crafty server");
      const fleet = await listCraftyServers();
      if (fleet.mode === "unconfigured") return fail("Crafty Controller is not connected");
      if (fleet.servers.length && !fleet.servers.some((s) => s.id === id)) return fail("That Crafty server no longer exists");
      await prisma.networkShowcaseServer.updateMany({ where: { craftyServerId: id }, data: { craftyServerId: null, pingSource: "MANUAL" } });
      if (slug) {
        const card = await prisma.networkShowcaseServer.findUnique({ where: { slug } });
        if (!card) return fail("Showcase server not found");
        await prisma.networkShowcaseServer.update({ where: { slug }, data: { craftyServerId: id, pingSource: "CRAFTY" } });
        await audit(user.id, "network.update", { type: "showcase", id: card.id }, { craftyServerId: id, pingSource: "CRAFTY" });
        revalidatePath("/admin/crafty");
        revalidatePath("/");
        return ok(undefined, `${card.nameEn} now shows live players from Crafty`);
      }
      await audit(user.id, "network.update", { type: "crafty", id }, { unlinked: true });
      revalidatePath("/admin/crafty");
      revalidatePath("/");
      return ok(undefined, "Showcase link removed");
    }),
  );
}

const linkSchema = z.object({
  craftyId: z.string().trim().min(1).max(64),
  ownerId: z.string().min(1, "Choose an owner"),
  name: z.string().trim().min(1).max(60),
  ramGb: z.number().int().min(1).max(512),
  monthlyPrice: z.number().min(0),
  staffOnly: z.boolean(),
  countsTowardPool: z.boolean(),
  publicIp: z.string().trim().max(64).optional(),
});

/** Bring a Crafty server under this panel: billing, ownership and power controls (migration bridge). */
export async function linkCraftyServer(input: z.input<typeof linkSchema>): Promise<ActionResult> {
  return safe(async () => {
    const staff = await requireAdmin();
    const parsed = linkSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const d = parsed.data;
    const owner = await prisma.user.findUnique({ where: { id: d.ownerId } });
    if (!owner) return fail("Owner not found");
    const live = await getCraftyServer(d.craftyId);
    const sw = guessSoftware(live.version);
    const existing = await prisma.server.findUnique({ where: { craftyId: d.craftyId } });
    const data = {
      name: d.name,
      ownerId: owner.id,
      ramGb: d.ramGb,
      staffOnly: d.staffOnly,
      countsTowardPool: d.countsTowardPool,
      monthlyPrice: d.staffOnly ? 0 : toMinor(d.monthlyPrice),
      numericIp: d.publicIp || null,
      port: live.port,
    };
    if (existing) {
      await prisma.server.update({ where: { id: existing.id }, data });
    } else {
      await prisma.server.create({
        data: {
          ...data,
          craftyId: d.craftyId,
          provisioner: "CRAFTY",
          isExternal: true,
          status: live.crashed ? "CRASHED" : live.running ? "RUNNING" : "STOPPED",
          edition: sw.software === "BEDROCK" ? "BEDROCK" : "JAVA",
          software: sw.software,
          version: sw.version,
          cpuCores: 2,
          storageGb: 20,
          expiresAt: d.monthlyPrice > 0 && !d.staffOnly ? new Date(Date.now() + 30 * 86_400_000) : null,
        },
      });
    }
    await audit(staff.id, "server.link_crafty", { type: "crafty", id: d.craftyId }, { owner: owner.email, staffOnly: d.staffOnly, monthlyPrice: d.monthlyPrice });
    revalidatePath("/admin/crafty");
    revalidatePath("/admin/servers");
    return ok(undefined, d.staffOnly ? `${d.name} marked Staff Only (hidden from the storefront)` : `${d.name} linked to ${owner.name ?? owner.email}`);
  });
}

export async function unlinkCraftyServer(serverId: string): Promise<ActionResult> {
  return safe(async () => {
    const staff = await requireAdmin();
    const server = await prisma.server.findUnique({ where: { id: serverId } });
    if (!server || server.provisioner !== "CRAFTY") return fail("Not a Crafty-linked server");
    // The Crafty server keeps running — only the panel record is retired. Its DNS records and ports are released
    // too, otherwise a retired record would keep the subdomain and the port reserved.
    await removeServerDns(server);
    await prisma.server.update({
      where: { id: serverId },
      data: { status: "TERMINATED", billingState: "DELETED", deletedAt: new Date(), craftyId: null, subdomain: null, port: null, bedrockPort: null, dnsARecordId: null, dnsSrvRecordId: null, dnsStatus: null, dnsError: null },
    });
    await audit(staff.id, "server.link_crafty", { type: "server", id: serverId }, { unlinked: server.craftyId });
    await notifyWaitlist();
    revalidatePath("/admin/crafty");
    return ok(undefined, "Unlinked — the server keeps running in Crafty");
  });
}
