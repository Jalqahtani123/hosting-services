"use server";

import { revalidatePath } from "next/cache";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertServerPerm, DESTRUCTIVE_STAFF_MESSAGE } from "@/lib/access";
import { fileStore, type FileEntry } from "@/lib/files";
import { parseProperties, updateProperties, DEFAULT_PROPERTIES } from "@/lib/properties";
import { toPropertiesMotd, stripMotd } from "@/lib/motd";
import { resetWorld, worldInfo } from "@/lib/world";
import { readPlayerLists, lookupUuid, editListOffline, type PlayerLists } from "@/lib/players";
import { addonFolder, installModrinth, listAddonVersions, projectsBySlug, searchModrinth, type AddonVersion, type SearchHit } from "@/lib/modrinth";
import { sha1OfRemoteZip } from "@/lib/url-import";
import { CLEARED_PACK, RESOURCE_PACK_MAX_BYTES, checkPackUrl, cleanPrompt, directPackUrl, packProperties, readResourcePack, type ResourcePackState } from "@/lib/resource-pack";
import { powerServer, sendCommand } from "@/lib/servers";
import { logActivity } from "@/lib/activity";
import { JAVA_VERSIONS } from "@/lib/java";
import { audit } from "@/lib/audit";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

const page = (id: string) => `/dashboard/servers/${id}`;
const NAME = /^[A-Za-z0-9_]{2,16}$/;

/* ───────────── World manager ───────────── */

export async function getWorldInfo(serverId: string): Promise<ActionResult<Awaited<ReturnType<typeof worldInfo>>>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    return ok(await worldInfo(server));
  });
}

export async function resetWorldAction(serverId: string, seed: string | null): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server, perms } = await assertServerPerm(serverId, user, "properties");
    if (!perms.destructive) return fail(DESTRUCTIVE_STAFF_MESSAGE);
    const wasRunning = server.status === "RUNNING" || server.status === "STARTING";
    if (wasRunning) await powerServer(serverId, "kill");
    try {
      await resetWorld(server, seed ?? undefined);
      await audit(user.id, "server.tool", { type: "server", id: serverId }, { tool: "world.reset", newSeed: seed !== null });
    } finally {
      // A failed reset must not leave a server that was running stopped.
      if (wasRunning) await powerServer(serverId, "start").catch(() => undefined);
    }
    revalidatePath(page(serverId));
    return ok(undefined, wasRunning ? "World reset, a fresh world is generating now" : "World reset, a fresh world generates on next start");
  });
}

/* ───────────── MOTD studio ───────────── */

export async function saveMotd(serverId: string, line1: string, line2: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "properties");
    if (stripMotd(line1).length > 59 || stripMotd(line2).length > 59) return fail("Each MOTD line fits about 59 characters in the server list");
    const store = fileStore(server);
    const text = await store.read("/server.properties").catch(() => DEFAULT_PROPERTIES);
    await store.write("/server.properties", updateProperties(text, { motd: toPropertiesMotd(line1.replace(/[\r\n]/g, ""), line2.replace(/[\r\n]/g, "")) }));
    return ok(undefined, "MOTD saved, restart the server to show it in the server list");
  });
}

export async function readMotd(serverId: string): Promise<ActionResult<string>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "properties");
    const text = await fileStore(server).read("/server.properties").catch(() => DEFAULT_PROPERTIES);
    return ok(parseProperties(text).motd ?? "");
  });
}

/* ───────────── Player manager ───────────── */

export async function getPlayers(serverId: string): Promise<ActionResult<PlayerLists>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "players");
    return ok(await readPlayerLists(server));
  });
}

export type PlayerAction = "kick" | "ban" | "pardon" | "op" | "deop" | "whitelist_add" | "whitelist_remove";

export async function playerAction(serverId: string, action: PlayerAction, name: string, reason?: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, action === "op" || action === "deop" ? "op" : "players");
    const player = name.trim();
    if (!NAME.test(player)) return fail("Minecraft names are 2–16 letters, numbers or underscores");
    const why = (reason ?? "").replace(/[\r\n]/g, " ").slice(0, 100);
    const online = server.status === "RUNNING";
    const cmd: Record<PlayerAction, string> = {
      kick: `kick ${player}${why ? ` ${why}` : ""}`,
      ban: `ban ${player}${why ? ` ${why}` : ""}`,
      pardon: `pardon ${player}`,
      op: `op ${player}`,
      deop: `deop ${player}`,
      whitelist_add: `whitelist add ${player}`,
      whitelist_remove: `whitelist remove ${player}`,
    };
    if (online) {
      await sendCommand(serverId, cmd[action]);
    } else {
      if (action === "kick") return fail("The server is offline, nobody to kick");
      const props = parseProperties(await fileStore(server).read("/server.properties").catch(() => DEFAULT_PROPERTIES));
      const profile = await lookupUuid(player, props["online-mode"] !== "false");
      const map = {
        ban: ["banned", "add"],
        pardon: ["banned", "remove"],
        op: ["ops", "add"],
        deop: ["ops", "remove"],
        whitelist_add: ["whitelist", "add"],
        whitelist_remove: ["whitelist", "remove"],
      } as const;
      const [list, op] = map[action];
      await editListOffline(server, list, op, profile, why);
    }
    const label: Record<PlayerAction, string> = {
      kick: "kicked",
      ban: "banned",
      pardon: "unbanned",
      op: "is now an operator",
      deop: "is no longer an operator",
      whitelist_add: "added to the whitelist",
      whitelist_remove: "removed from the whitelist",
    };
    await logActivity(serverId, user.id, "player.action", `${player} ${label[action]}`);
    return ok(undefined, `${player} ${label[action]}${online ? "" : " (saved, applies when the server starts)"}`);
  });
}

/* ───────────── Plugins / mods ───────────── */

export type AddonFile = { name: string; path: string; size: number; enabled: boolean; modifiedAt: string };

export async function listAddons(serverId: string): Promise<ActionResult<{ folder: string; files: AddonFile[] }>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    const folder = addonFolder(server.software);
    const entries: FileEntry[] = await fileStore(server).list(folder).catch(() => []);
    const files = entries
      .filter((e) => !e.isDir && /\.jar(\.disabled)?$/i.test(e.name))
      .map((e) => ({ name: e.name.replace(/\.disabled$/i, ""), path: e.path, size: e.size, enabled: !/\.disabled$/i.test(e.name), modifiedAt: e.modifiedAt }));
    return ok({ folder, files });
  });
}

export async function toggleAddon(serverId: string, filePath: string, enabled: boolean): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    const folder = addonFolder(server.software);
    if (path.posix.dirname(filePath) !== folder || !/\.jar(\.disabled)?$/i.test(filePath)) return fail("Not a plugin file");
    const base = filePath.replace(/\.disabled$/i, "");
    const to = enabled ? base : `${base}.disabled`;
    if (to !== filePath) await fileStore(server).rename(filePath, to);
    return ok(undefined, enabled ? "Enabled, restart to load it" : "Disabled, restart to unload it");
  });
}

export async function searchAddons(serverId: string, query: string): Promise<ActionResult<SearchHit[]>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    if (query.trim().length < 2) return ok([]);
    return ok(await searchModrinth(query.trim().slice(0, 60), server.software, server.version));
  });
}

const SLUG_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/i;

/** Cards (icon, description, downloads, updated) for a curated list of slugs: the Popular tab and the packs. */
export async function getAddonCards(serverId: string, slugs: string[]): Promise<ActionResult<SearchHit[]>> {
  return safe(async () => {
    const user = await requireUser();
    await assertServerPerm(serverId, user, "files");
    const clean = [...new Set(slugs)].filter((s) => SLUG_RE.test(s)).slice(0, 24);
    return ok(await projectsBySlug(clean));
  });
}

/** Versions of one project that fit this server (the dropdown on a card). */
export async function listAddonVersionsAction(serverId: string, slug: string): Promise<ActionResult<AddonVersion[]>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    if (!SLUG_RE.test(slug)) return fail("Invalid project");
    return ok(await listAddonVersions(slug, server.software, server.version));
  });
}

export async function installAddon(serverId: string, slug: string, versionId?: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    if (!SLUG_RE.test(slug)) return fail("Invalid project");
    if (versionId !== undefined && !/^[A-Za-z0-9]{6,16}$/.test(versionId)) return fail("Invalid version");
    const file = await installModrinth(server, slug, versionId);
    await audit(user.id, "server.tool", { type: "server", id: serverId }, { tool: "addon.install", slug, file, versionId });
    return ok(undefined, `Installed ${file}, restart the server to load it`);
  });
}

/* ───────────── Bedrock / PE (GeyserMC + Floodgate) ───────────── */

export async function setBedrock(serverId: string, enabled: boolean): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "properties");
    if (server.edition === "BEDROCK") return fail("This is already a Bedrock server, phones and consoles can join directly");
    if (server.software === "VANILLA") return fail("Vanilla can't run plugins. Switch to Paper or Purpur in Versions first, then enable Bedrock.");
    if (server.software === "FORGE" || server.software === "NEOFORGE") return fail("Geyser needs Paper, Purpur, Fabric or Velocity");
    const store = fileStore(server);
    const folder = addonFolder(server.software);
    if (enabled) {
      for (const slug of ["geyser", "floodgate"]) await installModrinth(server, slug);
    } else {
      const entries = await store.list(folder).catch(() => []);
      for (const e of entries) if (/^(geyser|floodgate)/i.test(e.name) && e.name.endsWith(".jar")) await store.rename(e.path, `${e.path}.disabled`);
    }
    await prisma.server.update({ where: { id: serverId }, data: { bedrockEnabled: enabled, startupDirty: true } });
    await audit(user.id, "server.tool", { type: "server", id: serverId }, { tool: "bedrock", enabled });
    revalidatePath(page(serverId));
    return ok(undefined, enabled ? "Bedrock support installed, restart the server to apply" : "Bedrock support turned off, restart to apply");
  });
}

/* ───────────── Java runtime ───────────── */

export async function setJavaVersion(serverId: string, version: number | null): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    await assertServerPerm(serverId, user, "properties");
    if (version !== null && !(JAVA_VERSIONS as readonly number[]).includes(version)) return fail("Unsupported Java version");
    await prisma.server.update({ where: { id: serverId }, data: { javaVersion: version, startupDirty: true } });
    revalidatePath(page(serverId));
    return ok(undefined, `Java ${version ?? "(automatic)"} selected, restart the server to switch`);
  });
}

/* ───────────── Resource pack ───────────── */

export async function getResourcePack(serverId: string): Promise<ActionResult<ResourcePackState>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "properties");
    const text = await fileStore(server).read("/server.properties").catch(() => DEFAULT_PROPERTIES);
    return ok(readResourcePack(parseProperties(text)));
  });
}

/** Checks the link (public, https, a real zip, <= 250 MB), works out its SHA-1 and writes the four server.properties keys. */
export async function saveResourcePack(serverId: string, input: { url: string; required: boolean; prompt: string }): Promise<ActionResult<ResourcePackState>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "properties");
    if (server.edition === "BEDROCK") return fail("Resource packs from a link are for Java servers");
    const check = checkPackUrl(directPackUrl(input.url));
    if (!check.ok) return fail(check.reason);
    const { sha1 } = await sha1OfRemoteZip(check.url, RESOURCE_PACK_MAX_BYTES);
    const state: ResourcePackState = { url: check.url, sha1, required: !!input.required, prompt: cleanPrompt(input.prompt ?? "") };
    const store = fileStore(server);
    const text = await store.read("/server.properties").catch(() => DEFAULT_PROPERTIES);
    await store.write("/server.properties", updateProperties(text, packProperties(state)));
    await prisma.server.update({ where: { id: serverId }, data: { startupDirty: true } });
    await audit(user.id, "server.tool", { type: "server", id: serverId }, { tool: "resourcepack.set", required: state.required });
    revalidatePath(page(serverId));
    return ok(state, "Resource pack saved, restart the server so players get it when they join");
  });
}

export async function removeResourcePack(serverId: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "properties");
    const store = fileStore(server);
    const text = await store.read("/server.properties").catch(() => DEFAULT_PROPERTIES);
    await store.write("/server.properties", updateProperties(text, CLEARED_PACK));
    await prisma.server.update({ where: { id: serverId }, data: { startupDirty: true } });
    await audit(user.id, "server.tool", { type: "server", id: serverId }, { tool: "resourcepack.remove" });
    revalidatePath(page(serverId));
    return ok(undefined, "Resource pack removed, restart the server to apply");
  });
}
