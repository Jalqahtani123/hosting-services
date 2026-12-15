"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { audit } from "@/lib/audit";
import { archiveServer, purgeArchivedServer, restoreServer } from "@/lib/server-archive-ops";
import { notifyWaitlist } from "@/lib/lifecycle";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

function refresh() {
  revalidatePath("/admin/servers");
  revalidatePath("/admin/ports");
  revalidatePath("/admin");
}

/** ADMIN only. Typed confirmation (the server's name) → stop, remove runtime + DNS, move the folder to _archived/. */
export async function archiveServerAction(serverId: string, confirmName: string): Promise<ActionResult<{ warnings: string[] }>> {
  return safe(async () => {
    const admin = await requireAdmin();
    const server = await prisma.server.findUnique({ where: { id: serverId } });
    if (!server) return fail("Server not found");
    if (confirmName.trim() !== server.name) return fail("Type the server's name exactly to confirm");
    let result;
    try {
      result = await archiveServer(serverId);
    } catch (err) {
      return fail(err instanceof Error ? err.message : "Archive failed");
    }
    await audit(admin.id, "server.archive", { type: "server", id: serverId }, {
      name: server.name,
      slug: server.slug,
      ownerId: server.ownerId,
      archivedPath: result.archivedPath,
      subdomain: server.subdomain,
      port: server.port,
      warnings: result.warnings,
    });
    await notifyWaitlist().catch(() => undefined);
    refresh();
    return ok({ warnings: result.warnings }, result.warnings.length ? `Server archived (${result.warnings.join("; ").slice(0, 160)})` : "Server archived — its folder was moved to the archive and its port and domain were released");
  });
}

export async function restoreArchivedServerAction(serverId: string, options: { start?: boolean; billing?: "KEEP" | "ACTIVE" } = {}): Promise<ActionResult<{ warnings: string[] }>> {
  return safe(async () => {
    const admin = await requireAdmin();
    let result;
    try {
      result = await restoreServer(serverId, { start: options.start === true, billing: options.billing === "ACTIVE" ? "ACTIVE" : "KEEP" });
    } catch (err) {
      return fail(err instanceof Error ? err.message : "Restore failed");
    }
    await audit(admin.id, "server.restore", { type: "server", id: serverId }, { start: options.start === true, billing: options.billing ?? "KEEP", port: result.port, subdomain: result.subdomain, warnings: result.warnings });
    refresh();
    return ok({ warnings: result.warnings }, result.warnings.length ? `Server restored. ${result.warnings.join(" ")}` : "Server restored");
  });
}

/** ADMIN only, ARCHIVED servers only, typed confirmation. Irreversible. */
export async function purgeArchivedServerAction(serverId: string, confirmName: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const server = await prisma.server.findUnique({ where: { id: serverId } });
    if (!server) return fail("Server not found");
    if (server.status !== "ARCHIVED") return fail("Only archived servers can be purged");
    if (confirmName.trim() !== server.name) return fail("Type the server's name exactly to confirm");
    let result;
    try {
      result = await purgeArchivedServer(serverId);
    } catch (err) {
      return fail(err instanceof Error ? err.message : "Purge failed");
    }
    await audit(admin.id, "server.purge", { type: "server", id: serverId }, { name: server.name, slug: server.slug, ownerId: server.ownerId, archivedPath: server.archivedPath, folderRemoved: result.folderRemoved });
    refresh();
    return ok(undefined, "Server purged permanently");
  });
}
