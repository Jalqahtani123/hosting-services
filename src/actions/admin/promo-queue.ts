"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { audit } from "@/lib/audit";
import { queueAssignments } from "@/lib/promo-queue";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

function refresh() {
  revalidatePath("/admin/settings");
  revalidatePath("/", "layout");
}

/** Persists the ordered promo campaign queue: queued ids get 0..n-1, every other code gets null. */
export async function savePromoQueue(orderedIds: string[]): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    if (!Array.isArray(orderedIds) || orderedIds.some((x) => typeof x !== "string")) return fail("Invalid queue");
    const all = (await prisma.promoCode.findMany({ select: { id: true } })).map((p) => p.id);
    const rows = queueAssignments(all, orderedIds);
    await prisma.$transaction(rows.map((r) => prisma.promoCode.update({ where: { id: r.id }, data: { barQueueOrder: r.barQueueOrder } })));
    await audit(admin.id, "promo.update", { type: "promo", id: "queue" }, { queue: rows.filter((r) => r.barQueueOrder !== null).sort((a, b) => a.barQueueOrder! - b.barQueueOrder!).map((r) => r.id) });
    refresh();
    return ok(undefined, "Promo campaign queue saved");
  });
}

const textSchema = z.object({ en: z.string().trim().max(160), ar: z.string().trim().max(160) });

/** Per-code promo bar copy (English / Arabic) shown on the storefront while the code is first in the queue. */
export async function savePromoBarText(promoId: string, input: z.input<typeof textSchema>): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = textSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const promo = await prisma.promoCode.findUnique({ where: { id: promoId }, select: { code: true } });
    if (!promo) return fail("Promo code not found");
    await prisma.promoCode.update({ where: { id: promoId }, data: { barTextEn: parsed.data.en || null, barTextAr: parsed.data.ar || null } });
    await audit(admin.id, "promo.update", { type: "promo", id: promoId }, { barText: { en: parsed.data.en, ar: parsed.data.ar } });
    refresh();
    return ok(undefined, `Bar text for ${promo.code} saved`);
  });
}

/** Master on/off switch for the storefront promo bar (the campaign queue above is its only content source). */
export async function setPromoBarEnabled(enabled: boolean): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    await prisma.siteSettings.update({ where: { id: "default" }, data: { promoBarEnabled: !!enabled } });
    await audit(admin.id, "settings.update", { type: "settings", id: "default" }, { promoBarEnabled: !!enabled });
    refresh();
    return ok(undefined, enabled ? "Promo bar is live" : "Promo bar hidden");
  });
}
