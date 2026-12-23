"use server";

import { requireUser } from "@/lib/session";
import { assertServerPerm } from "@/lib/access";
import { fileStore } from "@/lib/files";
import { logActivity } from "@/lib/activity";
import { allowHit } from "@/lib/rate-limit";
import { fail, ok, safe, type ActionResult } from "@/lib/action";
import { VELOCITY_SECRET_FILE } from "@/lib/proxy-config";

/**
 * Reveal-on-demand for a Velocity proxy's modern-forwarding secret. Owner-only REVEAL button (users with the Files permission can still read the file through the file manager), rate limited,
 * and the activity log records THAT it was viewed, never the value. The secret is not part of any page payload, log line or toast.
 */
export async function revealForwardingSecret(serverId: string): Promise<ActionResult<string>> {
  return safe(async () => {
    const user = await requireUser();
    const { server, perms } = await assertServerPerm(serverId, user, "properties");
    if (!perms.owner) return fail("Only the server owner can view the forwarding secret.");
    if (server.software !== "VELOCITY") return fail("Only Velocity proxies use a forwarding secret.");
    if (!allowHit(`proxy-secret:${user.id}:${serverId}`, 10, 60_000)) return fail("Too many requests, try again in a minute.");
    const secret = (await fileStore(server).read(`/${VELOCITY_SECRET_FILE}`).catch(() => "")).trim();
    if (!secret) return fail("No forwarding secret yet. Start the proxy once or reinstall it, then try again.");
    await logActivity(serverId, user.id, "proxy.secret.reveal");
    return ok(secret);
  });
}
