"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/session";
import { convertTrialServer } from "@/lib/trial-service";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

/** "Keep Server & Renew with QAR": one wallet debit at the renewal price, then the trial becomes a normal paid server. */
export async function keepTrialServer(serverId: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const r = await convertTrialServer(user.id, String(serverId ?? ""));
    if (!r.ok) return fail(r.error);
    revalidatePath("/dashboard");
    revalidatePath(`/dashboard/servers/${serverId}`);
    return ok(undefined, "Server kept and renewed for 30 days. Press Start to bring it online.");
  });
}
