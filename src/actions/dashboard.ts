"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

import { DASHBOARD_WIDGETS } from "@/lib/widgets";

export async function saveDashboardLayout(order: string[]): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const clean = order.filter((w) => (DASHBOARD_WIDGETS as readonly string[]).includes(w));
    await prisma.user.update({ where: { id: user.id }, data: { dashboardLayout: clean } });
    return ok();
  });
}

export async function createGroup(name: string, color = "#6366f1"): Promise<ActionResult<{ id: string }>> {
  return safe(async () => {
    const user = await requireUser();
    const n = name.trim();
    if (!n || n.length > 40) return fail("Group name must be 1–40 characters");
    const count = await prisma.serverGroup.count({ where: { userId: user.id } });
    if (count >= 20) return fail("Maximum of 20 groups");
    const g = await prisma.serverGroup.create({ data: { userId: user.id, name: n, color, sortOrder: count } });
    revalidatePath("/dashboard");
    return ok({ id: g.id });
  });
}

export async function updateGroup(id: string, data: { name?: string; color?: string; collapsed?: boolean }): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const res = await prisma.serverGroup.updateMany({
      where: { id, userId: user.id },
      data: {
        ...(data.name !== undefined ? { name: data.name.trim().slice(0, 40) || "Group" } : {}),
        ...(data.color && /^#[0-9a-f]{6}$/i.test(data.color) ? { color: data.color } : {}),
        ...(data.collapsed !== undefined ? { collapsed: data.collapsed } : {}),
      },
    });
    if (!res.count) return fail("Group not found");
    revalidatePath("/dashboard");
    return ok();
  });
}

export async function deleteGroup(id: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    await prisma.serverGroup.deleteMany({ where: { id, userId: user.id } });
    revalidatePath("/dashboard");
    return ok();
  });
}

/** Persists the full board: group order plus every server's group & position. */
export async function saveServerBoard(board: { groupId: string | null; serverIds: string[] }[], groupOrder: string[]): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const groups = await prisma.serverGroup.findMany({ where: { userId: user.id }, select: { id: true } });
    const groupIds = new Set(groups.map((g) => g.id));
    const owned = new Set((await prisma.server.findMany({ where: { ownerId: user.id }, select: { id: true } })).map((s) => s.id));
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    for (const col of board) {
      if (col.groupId && !groupIds.has(col.groupId)) continue;
      col.serverIds.forEach((sid, i) => {
        if (owned.has(sid)) ops.push(prisma.server.update({ where: { id: sid }, data: { groupId: col.groupId, sortOrder: i } }));
      });
    }
    groupOrder.forEach((gid, i) => {
      if (groupIds.has(gid)) ops.push(prisma.serverGroup.update({ where: { id: gid }, data: { sortOrder: i } }));
    });
    await prisma.$transaction(ops);
    return ok();
  });
}
