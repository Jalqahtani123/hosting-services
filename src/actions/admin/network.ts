"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { listCraftyServers } from "@/lib/crafty";
import { portPoolConfig } from "@/lib/ports";
import { networkModeSchema, slugProblem, type NetworkModeInput } from "@/lib/network-modes";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

const PERM = "canManageNetworkShowcase" as const;

function refresh() {
  revalidatePath("/");
  revalidatePath("/servers");
  revalidatePath("/admin/network");
}

/** Owner-side Crafty servers: those whose port is below the customer pool (customer servers are never linkable). */
export async function listOwnerCraftyServers(): Promise<ActionResult<{ id: string; name: string; port: number }[]>> {
  return safe(async () => {
    await requirePermission(PERM);
    return ok(await ownerCraftyServers());
  });
}

async function ownerCraftyServers(): Promise<{ id: string; name: string; port: number }[]> {
  const pool = portPoolConfig();
  const { servers } = await listCraftyServers();
  return servers.filter((s) => s.port !== null && s.port < pool.start).map((s) => ({ id: s.id, name: s.name, port: s.port as number }));
}

export async function checkNetworkSlug(slug: string, excludeId?: string): Promise<{ available: boolean; reason?: string }> {
  await requirePermission(PERM);
  const s = slug.trim().toLowerCase();
  const problem = slugProblem(s);
  if (problem) return { available: false, reason: problem };
  const taken = await prisma.networkShowcaseServer.findFirst({ where: { slug: s, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true } });
  return taken ? { available: false, reason: "Already used" } : { available: true };
}

async function dataFrom(input: NetworkModeInput): Promise<{ error: string } | { data: Prisma.NetworkShowcaseServerUncheckedCreateInput }> {
  const parsed = networkModeSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;
  if (v.pingSource === "CRAFTY") {
    const linkable = await ownerCraftyServers();
    if (!linkable.some((s) => s.id === v.craftyServerId)) return { error: "That Crafty server can't be linked (only owner servers below the customer port pool)" };
  }
  return {
    data: {
      slug: v.slug,
      nameEn: v.nameEn,
      nameAr: v.nameAr,
      categoryBadgeEn: v.categoryBadgeEn,
      categoryBadgeAr: v.categoryBadgeAr,
      descriptionEn: v.descriptionEn,
      descriptionAr: v.descriptionAr,
      accentColor: v.accentColor.toLowerCase(),
      iconName: v.iconName,
      connectAddress: v.connectAddress,
      supportedVersions: v.supportedVersions,
      pingSource: v.pingSource,
      craftyServerId: v.pingSource === "CRAFTY" ? v.craftyServerId ?? null : null,
      pingHost: v.pingSource === "PING" ? v.pingHost ?? null : null,
      pingPort: v.pingSource === "PING" ? v.pingPort ?? null : null,
      ...(v.pingSource === "MANUAL" ? { cachedOnlinePlayers: v.manualOnline, cachedMaxPlayers: v.manualMax, cachedOnline: v.manualIsOnline } : {}),
      isFeatured: v.isFeatured,
      isVisible: v.isVisible,
    },
  };
}

export async function createNetworkMode(input: NetworkModeInput): Promise<ActionResult<{ id: string }>> {
  return safe(async () => {
    const { user } = await requirePermission(PERM);
    const r = await dataFrom(input);
    if ("error" in r) return fail(r.error);
    const slug = await checkNetworkSlug(r.data.slug);
    if (!slug.available) return fail(`Slug: ${slug.reason}`);
    const last = await prisma.networkShowcaseServer.aggregate({ _max: { sortOrder: true } });
    const row = await prisma.networkShowcaseServer.create({ data: { ...r.data, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
    await audit(user.id, "network.update", { type: "network", id: row.id }, { op: "create", slug: row.slug });
    refresh();
    return ok({ id: row.id }, "Mode added");
  });
}

export async function updateNetworkMode(id: string, input: NetworkModeInput): Promise<ActionResult> {
  return safe(async () => {
    const { user } = await requirePermission(PERM);
    const existing = await prisma.networkShowcaseServer.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return fail("Mode not found");
    const r = await dataFrom(input);
    if ("error" in r) return fail(r.error);
    const slug = await checkNetworkSlug(r.data.slug, id);
    if (!slug.available) return fail(`Slug: ${slug.reason}`);
    await prisma.networkShowcaseServer.update({ where: { id }, data: r.data });
    await audit(user.id, "network.update", { type: "network", id }, { op: "update", slug: r.data.slug });
    refresh();
    return ok(undefined, "Mode saved");
  });
}

export async function setNetworkModeVisible(id: string, isVisible: boolean): Promise<ActionResult> {
  return safe(async () => {
    const { user } = await requirePermission(PERM);
    await prisma.networkShowcaseServer.update({ where: { id }, data: { isVisible } });
    await audit(user.id, "network.update", { type: "network", id }, { op: "visibility", isVisible });
    refresh();
    return ok(undefined, isVisible ? "Mode is now visible" : "Mode hidden from the storefront");
  });
}

export async function deleteNetworkMode(id: string): Promise<ActionResult> {
  return safe(async () => {
    const { user } = await requirePermission(PERM);
    const row = await prisma.networkShowcaseServer.findUnique({ where: { id }, select: { slug: true } });
    if (!row) return fail("Mode not found");
    await prisma.networkShowcaseServer.delete({ where: { id } });
    await audit(user.id, "network.update", { type: "network", id }, { op: "delete", slug: row.slug });
    refresh();
    return ok(undefined, "Mode deleted");
  });
}

/** Persists drag-and-drop order: ids in their new top-to-bottom order. */
export async function reorderNetworkModes(ids: string[]): Promise<ActionResult> {
  return safe(async () => {
    const { user } = await requirePermission(PERM);
    if (!Array.isArray(ids) || ids.length === 0 || new Set(ids).size !== ids.length) return fail("Invalid order");
    const existing = await prisma.networkShowcaseServer.findMany({ select: { id: true } });
    const known = new Set(existing.map((e) => e.id));
    if (ids.some((i) => !known.has(i))) return fail("Unknown mode in the list — refresh and try again");
    await prisma.$transaction(ids.map((id, i) => prisma.networkShowcaseServer.update({ where: { id }, data: { sortOrder: i } })));
    await audit(user.id, "network.update", { type: "network", id: "order" }, { op: "reorder", ids });
    refresh();
    return ok(undefined, "Order saved");
  });
}
