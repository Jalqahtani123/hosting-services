"use server";

import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertServerPerm } from "@/lib/access";
import { fileStore } from "@/lib/files";
import { guardServerProperties, isServerPropertiesPath } from "@/lib/port-lock";
import { ZipError, extractZipToStore } from "@/lib/zip-extract";
import { downloadFromUrl } from "@/lib/url-import";
import { sftpEnabled, sftpPublicInfo } from "@/lib/sftp-server";
import { ptero } from "@/lib/provisioner/pterodactyl";
import { checkUpdates, applyAddonUpdate } from "@/lib/updates";
import { applyPresetToServer } from "@/lib/preset-apply";
import { logActivity } from "@/lib/activity";
import type { AddonUpdate } from "@/lib/updates-core";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

export type SftpDetails = { mode: "builtin" | "pterodactyl" | "unavailable"; host: string; port: number; username: string; hasPassword: boolean; reason?: string };

export async function getSftpDetails(serverId: string): Promise<ActionResult<SftpDetails>> {
  return safe<SftpDetails>(async () => {
    const user = await requireUser();
    const { server, perms } = await assertServerPerm(serverId, user, "files");
    const maskHost = (h: string) => (perms.seeNetwork || !h ? h : "***.***.***.***");
    const node = server.nodeId ? await prisma.node.findUnique({ where: { id: server.nodeId } }) : null;
    if (server.provisioner === "PTERODACTYL" && server.pterodactylUuid) {
      type S = { attributes: { sftp_details: { ip: string; port: number } } };
      type A = { attributes: { username: string } };
      const [s, a] = await Promise.all([ptero<S>("client", `/servers/${server.pterodactylUuid}`), ptero<A>("client", "/account")]);
      return ok({ mode: "pterodactyl", host: maskHost(s.attributes.sftp_details.ip), port: s.attributes.sftp_details.port, username: `${a.attributes.username}.${server.pterodactylUuid}`, hasPassword: true, reason: "Use your panel account password." });
    }
    if ((server.provisioner !== "MOCK" && server.provisioner !== "DOCKER") || !sftpEnabled()) {
      return ok({ mode: "unavailable", host: "", port: 0, username: "", hasPassword: false, reason: sftpEnabled() ? "SFTP isn't available for this server type." : "SFTP is turned off for this host." });
    }
    const info = sftpPublicInfo(node?.publicIp ?? null);
    return ok({ mode: "builtin", ...info, host: maskHost(info.host), username: server.id, hasPassword: !!server.sftpPasswordHash });
  });
}

/** Generates a new SFTP password, stores only its hash and shows it once. */
export async function resetSftpPassword(serverId: string): Promise<ActionResult<{ password: string }>> {
  return safe(async () => {
    const user = await requireUser();
    await assertServerPerm(serverId, user, "files");
    const password = crypto.randomBytes(12).toString("base64url");
    await prisma.server.update({ where: { id: serverId }, data: { sftpPasswordHash: await bcrypt.hash(password, 10) } });
    await logActivity(serverId, user.id, "sftp.password_reset", "SFTP password reset");
    return ok({ password }, "New SFTP password created, copy it now, it won't be shown again");
  });
}

export async function importFromUrl(serverId: string, url: string, dir: string, extract: boolean): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    const { name, data } = await downloadFromUrl(url);
    const store = fileStore(server);
    if (extract && name.toLowerCase().endsWith(".zip")) {
      // Same guarded path as the extract route: server.properties inside the archive can't unlock ports or the player cap.
      try {
        await extractZipToStore(store, dir, data, (rel, d) => (isServerPropertiesPath(`${dir === "/" ? "" : dir}/${rel}`) ? Buffer.from(guardServerProperties(d.toString("utf8"), server), "utf8") : d));
      } catch (err) {
        if (err instanceof ZipError) return fail(err.message);
        throw err;
      }
    } else {
      await store.upload(dir, name, isServerPropertiesPath(`${dir}/${name}`) ? Buffer.from(guardServerProperties(data.toString("utf8"), server), "utf8") : data, false);
    }
    await logActivity(serverId, user.id, "files.import_url", `${name} (${Math.round(data.length / 1024)} KB) → ${dir}`);
    return ok(undefined, `Imported ${name}${extract && name.endsWith(".zip") ? " and extracted it" : ""}`);
  });
}

export async function checkAddonUpdates(serverId: string): Promise<ActionResult<{ addons: AddonUpdate[]; paper: { current: number; latest: number; version: string } | null }>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    return ok(await checkUpdates(server));
  });
}

export async function updateAddon(serverId: string, file: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    const msg = await applyAddonUpdate(server, file);
    await logActivity(serverId, user.id, "plugins.update", msg);
    return ok(undefined, `Updated ${msg} (backup taken first), restart to load it`);
  });
}

export async function applyPreset(serverId: string, presetId: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "settings");
    if (server.status === "RUNNING" || server.status === "STARTING") return fail("Stop the server first, installing a preset changes its software and files");
    const msg = await applyPresetToServer(server, presetId);
    await logActivity(serverId, user.id, "preset.apply", msg);
    revalidatePath(`/dashboard/servers/${serverId}`);
    return ok(undefined, msg);
  });
}
