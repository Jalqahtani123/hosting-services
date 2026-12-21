"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertTrialAdmin, createTrialServer } from "@/lib/trial-service";
import type { TrialServerInput } from "@/lib/trial";
import { getCapacity } from "@/lib/capacity";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

export type TrialUserHit = { id: string; label: string; email: string };

/** ADMIN only (staff get a 403 result). Searches users by email or name for the trial creator. */
export async function searchTrialUsers(query: string): Promise<ActionResult<TrialUserHit[]>> {
  return safe(async () => {
    const forbidden = assertTrialAdmin(await requireUser());
    if (forbidden) return fail(forbidden.error);
    const q = String(query ?? "").trim().slice(0, 80);
    if (q.length < 2) return ok([]);
    const rows = await prisma.user.findMany({
      where: { OR: [{ email: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] },
      select: { id: true, name: true, email: true },
      orderBy: { createdAt: "desc" },
      take: 8,
    });
    return ok(rows.map((r) => ({ id: r.id, label: r.name ?? r.email, email: r.email })));
  });
}

/** Free RAM left in the pool, shown next to the RAM field so the admin sees what fits. */
export async function trialPoolRamLeft(): Promise<ActionResult<{ remainingRamGb: number }>> {
  return safe(async () => {
    const forbidden = assertTrialAdmin(await requireUser());
    if (forbidden) return fail(forbidden.error);
    const cap = await getCapacity();
    return ok({ remainingRamGb: cap.remainingRamGb });
  });
}

export async function createTrialServerAction(input: TrialServerInput): Promise<ActionResult<{ serverId: string }>> {
  return safe(async () => {
    const actor = await requireUser();
    const r = await createTrialServer(actor, input);
    if (!r.ok) return fail(r.error);
    revalidatePath("/admin/servers");
    revalidatePath("/admin");
    return ok(r.data, "Server created and installing");
  });
}
