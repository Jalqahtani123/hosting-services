"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertServerPerm, DESTRUCTIVE_STAFF_MESSAGE } from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { audit } from "@/lib/audit";
import { fileStore } from "@/lib/files";
import { createBackup } from "@/lib/backups";
import { powerServer, provisionServer } from "@/lib/servers";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

const page = (id: string) => `/dashboard/servers/${id}`;

async function stopIfRunning(serverId: string, status: string) {
  if (status === "RUNNING" || status === "STARTING") await powerServer(serverId, "stop").catch(() => undefined);
}

/** Re-create the server runtime (container / panel entry) while keeping every file. Requires the exact server name. */
export async function reinstallServerSoftware(serverId: string, typedName: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server, perms } = await assertServerPerm(serverId, user, "files");
    if (!perms.destructive) return fail(DESTRUCTIVE_STAFF_MESSAGE);
    if (typedName.trim() !== server.name) return fail("Type the exact server name to confirm");
    if (server.isExternal || server.provisioner === "EXTERNAL") return fail("Externally managed servers cannot be reinstalled here");
    if (server.status === "INSTALLING") return fail("The server is already installing");
    if (server.status === "SUSPENDED") return fail("A suspended server cannot be reinstalled");
    await stopIfRunning(serverId, server.status);
    await provisionServer(serverId, { start: false });
    await logActivity(serverId, user.id, "server.reinstall", "Runtime re-created (files kept)");
    await audit(user.id, "server.update", { type: "server", id: serverId }, { reinstalled: true, by: "customer-panel" });
    revalidatePath(page(serverId));
    return ok(undefined, "Server software reinstalled — your files were kept. Press Start when ready.");
  });
}

/** Delete everything in the server folder after taking an automatic backup (the wipe is refused if the backup fails). */
export async function wipeServerFiles(serverId: string, typedName: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server, perms } = await assertServerPerm(serverId, user, "files");
    if (!perms.destructive) return fail(DESTRUCTIVE_STAFF_MESSAGE);
    if (typedName.trim() !== server.name) return fail("Type the exact server name to confirm");
    if (server.isExternal || server.provisioner === "EXTERNAL") return fail("Externally managed servers cannot be wiped here");
    if (server.status === "INSTALLING" || server.status === "SUSPENDED") return fail("The server must not be installing or suspended");
    await stopIfRunning(serverId, server.status);
    const backup = await createBackup(server, `Before wipe ${new Date().toISOString().slice(0, 16).replace("T", " ")}`);
    const store = fileStore(server);
    const entries = await store.list("/");
    if (entries.length) await store.remove(entries.map((e) => e.path));
    await prisma.server.update({ where: { id: serverId }, data: { startupDirty: true } });
    await logActivity(serverId, user.id, "server.wipe", `All files deleted (backup "${backup.name}" taken first)`);
    await audit(user.id, "server.update", { type: "server", id: serverId }, { wiped: true, backupId: backup.id });
    revalidatePath(page(serverId));
    return ok(undefined, `All files deleted. A backup (“${backup.name}”) was saved first.`);
  });
}
