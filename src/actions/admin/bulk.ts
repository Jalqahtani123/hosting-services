"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/rbac";
import type { PermissionKey } from "@/lib/rbac";
import { getServerAccess } from "@/lib/access";
import { staffServerFilter } from "@/lib/staff-server-access";
import { audit } from "@/lib/audit";
import { powerServer, sendCommand } from "@/lib/servers";
import { syncServerDns } from "@/lib/dns";
import { bulkSummary, BULK_MAX, type BulkAction, type BulkResult } from "@/lib/bulk-summary";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

const PERMISSION: Record<BulkAction, PermissionKey> = {
  restart: "canPowerServers",
  dns: "canViewAllServers",
  say: "canSendConsoleCommands",
};

/**
 * Bulk server toolbar. The permission is checked once up-front, then per-server access is checked for every id.
 * Servers are processed sequentially so a slow node or Cloudflare rate limit can't be hammered.
 */
export async function bulkServerAction(ids: string[], action: BulkAction, message?: string): Promise<ActionResult<{ results: BulkResult[] }>> {
  return safe(async () => {
    if (!(action in PERMISSION)) return fail("Unknown bulk action");
    const { user } = await requirePermission(PERMISSION[action]);
    const unique = [...new Set(ids)].filter((x) => typeof x === "string" && x);
    if (!unique.length) return fail("Select at least one server");
    if (unique.length > BULK_MAX) return fail(`Select at most ${BULK_MAX} servers at a time`);
    let text = "";
    if (action === "say") {
      text = (message ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 200);
      if (!text) return fail("Write a message to broadcast");
    }
    // Names only for servers in the caller's scope: an unassigned id stays an opaque id in the results.
    const names = new Map((await prisma.server.findMany({ where: { AND: [{ id: { in: unique } }, staffServerFilter(user)] }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
    const results: BulkResult[] = [];
    for (const id of unique) {
      const name = names.get(id) ?? id;
      try {
        const access = await getServerAccess(id, user);
        if (!access) throw new Error("not found or no access");
        if (action === "restart") {
          if (!access.perms.power) throw new Error("no power permission");
          if (access.server.provisioner === "EXTERNAL") throw new Error("external server");
          await powerServer(id, "restart");
        } else if (action === "say") {
          if (!access.perms.console) throw new Error("no console permission");
          if (access.server.status !== "RUNNING") throw new Error("not running");
          await sendCommand(id, `say ${text}`);
        } else {
          const res = await syncServerDns(id);
          if (res.status === "DISABLED") throw new Error("Cloudflare isn't configured");
          if (res.status === "ERROR") throw new Error(res.error ?? "DNS sync failed");
        }
        results.push({ id, name, ok: true });
      } catch (err) {
        results.push({ id, name, ok: false, error: err instanceof Error ? err.message.slice(0, 120) : "failed" });
      }
    }
    const summary = bulkSummary(action, results);
    await audit(user.id, "server.bulk", { type: "server", id: "bulk" }, { action, count: unique.length, ok: results.filter((r) => r.ok).length, ids: unique, ...(action === "say" ? { message: text } : {}) });
    revalidatePath("/admin/servers");
    revalidatePath("/admin");
    return results.some((r) => r.ok) || !results.length ? ok({ results }, summary) : fail(summary);
  });
}
