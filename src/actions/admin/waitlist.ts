"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { audit } from "@/lib/audit";
import { getCapacity } from "@/lib/capacity";
import { sendMail } from "@/lib/mail";
import { getSettings } from "@/lib/settings";
import { linkBase } from "@/lib/request-origin";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

/** Emails only the oldest un-notified waitlist entry that a spot is open (the “Notify now” button emails everyone). */
export async function notifyNextWaitlistPlayer(): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const cap = await getCapacity();
    if (cap.outOfStock) return fail("No hosting spot is free yet — free a spot or raise the limit first");
    const next = await prisma.waitlistEntry.findFirst({ where: { notifiedAt: null }, orderBy: { createdAt: "asc" } });
    if (!next) return ok(undefined, "Nobody new is waiting");
    const s = await getSettings();
    const base = await linkBase(); // emails always carry the public URL, never the admin's LAN host
    // Claim first so a double click can't email the same player twice.
    const claimed = await prisma.waitlistEntry.updateMany({ where: { id: next.id, notifiedAt: null }, data: { notifiedAt: new Date() } });
    if (!claimed.count) return ok(undefined, "Already notified");
    await sendMail(
      next.email,
      `${s.brandName}: a hosting spot just opened`,
      `Hi ${next.name ?? ""},\n\nGood news — a hosting spot is available right now. Spots are first come, first served:\n${base}/order\n\nYou're receiving this because you joined the waitlist.`,
    ).catch(() => undefined);
    await audit(admin.id, "waitlist.update", { type: "waitlist", id: next.id }, { notifiedNext: true });
    revalidatePath("/admin");
    return ok(undefined, `Emailed the next player in line (${next.name ?? next.email})`);
  });
}
