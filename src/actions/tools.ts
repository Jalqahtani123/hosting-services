"use server";

import { revalidatePath } from "next/cache";
import path from "node:path";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { assertServerPerm, DESTRUCTIVE_STAFF_MESSAGE, powerPermission } from "@/lib/access";
import { fileStore, type FileEntry } from "@/lib/files";
import { parseProperties, updateProperties, DEFAULT_PROPERTIES } from "@/lib/properties";
import { toPropertiesMotd, toBedrockServerName, validateMotd, motdProblemMessage } from "@/lib/motd";
import { resetWorld, worldInfo } from "@/lib/world";
import { readPlayerLists, lookupUuid, editListOffline, type PlayerLists } from "@/lib/players";
import { addonFolder, installModrinth, listAddonVersions, type AddonVersion } from "@/lib/modrinth";
import { sha1OfRemoteZip } from "@/lib/url-import";
import { browseAddons, installProject, resolveResourcePack, type BrowseResult } from "@/lib/addon-install";
import { safeFileName, effectiveType, type AddonCategory, type AddonSource, type ProjectType, type SourceFilter } from "@/lib/addon-sources";
import { CLEARED_PACK, PACK_DIR, RESOURCE_PACK_MAX_BYTES, checkPackUrl, cleanPrompt, directPackUrl, packProperties, readResourcePack, type ResourcePackState } from "@/lib/resource-pack";
import { powerServer, sendCommand } from "@/lib/servers";
import { logActivity } from "@/lib/activity";
import { JAVA_VERSIONS, checkJava } from "@/lib/java";
import { isProxy } from "@/lib/minecraft";
import { audit } from "@/lib/audit";
import { getLocale, t } from "@/lib/i18n";
import { InstallError, installMessage } from "@/lib/modpack-compat";
import { offlineUuid } from "@/lib/uuid";
import { formatUuid, isValidMcName } from "@/lib/player-lookup";
import { SAVE_SETTLE_MS, clampWarning, restartSteps, type RestartStep } from "@/lib/restart-plan";
import { linkBase } from "@/lib/request-origin";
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
    const bedrock = server.edition === "BEDROCK";
    const problem = validateMotd(line1, line2, bedrock ? "BEDROCK" : "JAVA")[0];
    if (problem) return fail(motdProblemMessage(problem));
    const store = fileStore(server);
    const text = await store.read("/server.properties").catch(() => DEFAULT_PROPERTIES);
    // Bedrock Dedicated Server has no motd key: its list title is server-name (one line, plain text).
    const updates: Record<string, string> = bedrock ? { "server-name": toBedrockServerName(line1) } : { motd: toPropertiesMotd(line1.replace(/[\r\n]/g, ""), line2.replace(/[\r\n]/g, "")) };
    await store.write("/server.properties", updateProperties(text, updates));
    return ok(undefined, "MOTD saved, restart the server to show it in the server list");
  });
}

export async function readMotd(serverId: string): Promise<ActionResult<string>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "properties");
    const text = await fileStore(server).read("/server.properties").catch(() => DEFAULT_PROPERTIES);
    const props = parseProperties(text);
    return ok((server.edition === "BEDROCK" ? props["server-name"] : props.motd) ?? "");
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

const TYPES: readonly ProjectType[] = ["plugin", "mod", "modpack", "resourcepack"];
const CATS: readonly AddonCategory[] = ["popular", "performance", "admin", "world", "modpacks"];
const SOURCES: readonly SourceFilter[] = ["all", "modrinth", "curseforge"];

/** The unified grid: Modrinth + CurseForge for this server's version and loader, popular first. */
export async function browseAddonsAction(serverId: string, input: { projectType: ProjectType; category: AddonCategory; source: SourceFilter; query: string }): Promise<ActionResult<BrowseResult>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    if (!TYPES.includes(input.projectType) || !CATS.includes(input.category) || !SOURCES.includes(input.source)) return fail("Invalid search");
    if (server.software === "BEDROCK" || (server.software === "VANILLA" && input.projectType !== "resourcepack")) return fail("This server type can't install that");
    const projectType = effectiveType(input.projectType, input.category, server.software);
    return ok(await browseAddons({ ...input, projectType, query: String(input.query ?? ""), software: server.software, mcVersion: server.version }));
  });
}

const SLUG_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/i;

/** Versions of one project that fit this server (the dropdown on a card). */
export async function listAddonVersionsAction(serverId: string, slug: string): Promise<ActionResult<AddonVersion[]>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    if (!SLUG_RE.test(slug)) return fail("Invalid project");
    return ok(await listAddonVersions(slug, server.software, server.version));
  });
}

export async function installAddon(serverId: string, slug: string, versionId?: string, source?: AddonSource, projectType?: ProjectType): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    if (!SLUG_RE.test(slug)) return fail("Invalid project");
    if (server.software === "VANILLA") return fail(t(await getLocale(), "addon.err.vanilla"));
    if (versionId !== undefined && !/^[A-Za-z0-9]{6,16}$/.test(versionId)) return fail("Invalid version");
    if ((source !== undefined && !["modrinth", "curseforge"].includes(source)) || (projectType !== undefined && !TYPES.includes(projectType))) return fail("Invalid project");
    if (source === "curseforge" || projectType === "modpack") {
      const lang = await getLocale();
      let done;
      try {
        done = await installProject(server, { source: source ?? "modrinth", projectType: projectType ?? "mod", ref: slug, versionId });
      } catch (err) {
        if (err instanceof InstallError) return fail(t(lang, err.key, err.vars));
        throw err;
      }
      await audit(user.id, "server.tool", { type: "server", id: serverId }, { tool: "addon.install", slug, file: done.file, source, projectType, installed: done.installed, skipped: done.skipped });
      revalidatePath(page(serverId));
      return ok(undefined, installMessage(lang, done));
    }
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
    const { server } = await assertServerPerm(serverId, user, "properties");
    if (version !== null && !(JAVA_VERSIONS as readonly number[]).includes(version)) return fail("Unsupported Java version");
    if (version !== null && isProxy(server.software)) {
      const check = checkJava(version, server.version, server.software);
      if (check.level === "block") return fail(check.message);
    }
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

type PackWriter = { user: Awaited<ReturnType<typeof requireUser>>; server: Awaited<ReturnType<typeof assertServerPerm>>["server"] };

/** Writes resource-pack + resource-pack-sha1 (and the other pack keys) into server.properties; the server then needs a restart. */
async function writePack({ user, server }: PackWriter, state: ResourcePackState, how: string): Promise<ActionResult<ResourcePackState>> {
  const store = fileStore(server);
  const text = await store.read("/server.properties").catch(() => DEFAULT_PROPERTIES);
  await store.write("/server.properties", updateProperties(text, packProperties(state)));
  await prisma.server.update({ where: { id: server.id }, data: { startupDirty: true } });
  await audit(user.id, "server.tool", { type: "server", id: server.id }, { tool: "resourcepack.set", required: state.required, how });
  revalidatePath(page(server.id));
  return ok(state, "Resource pack saved, restart the server so players get it when they join");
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
    return writePack({ user, server }, { url: check.url, sha1, required: !!input.required, prompt: cleanPrompt(input.prompt ?? "") }, "link");
  });
}

/** 1-click resource pack from Modrinth / CurseForge: finds the .zip for this Minecraft version, verifies its SHA-1 and applies it. */
export async function installResourcePack(serverId: string, input: { source: AddonSource; ref: string; required: boolean; prompt: string }): Promise<ActionResult<ResourcePackState>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "properties");
    if (server.edition === "BEDROCK") return fail("Resource packs from a link are for Java servers");
    if (!SLUG_RE.test(input.ref ?? "") || !["modrinth", "curseforge"].includes(input.source)) return fail("Invalid project");
    const pack = await resolveResourcePack(server, { source: input.source, projectType: "resourcepack", ref: input.ref });
    const check = checkPackUrl(pack.url);
    if (!check.ok) return fail(check.reason);
    const done = await writePack({ user, server }, { url: check.url, sha1: pack.sha1, required: !!input.required, prompt: cleanPrompt(input.prompt ?? "") }, `${input.source}:${input.ref}`);
    return done.ok && !pack.exact ? ok(done.data, "Resource pack saved. There is no build for this exact Minecraft version, the closest one was used. Restart the server to apply it") : done;
  });
}

/** A .zip dropped into the Resource Pack tab (already uploaded to /resource-packs): fingerprints it and points server.properties at the panel's pack link. */
export async function applyUploadedPack(serverId: string, fileName: string, input: { required: boolean; prompt: string }): Promise<ActionResult<ResourcePackState>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "properties");
    if (server.edition === "BEDROCK") return fail("Resource packs from a link are for Java servers");
    const name = safeFileName(fileName, [".zip"]);
    if (!name) return fail("Use a .zip file with a simple name");
    const data = await fileStore(server).readBinary(`${PACK_DIR}/${name}`).catch(() => null);
    if (!data) return fail("The upload was not found, try dropping it again");
    if (data.length > RESOURCE_PACK_MAX_BYTES) return fail("The pack is larger than 250 MB, Minecraft won't load it");
    if (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b) return fail("That file is not a .zip");
    const url = `${await linkBase()}/api/packs/${server.id}/${encodeURIComponent(name)}`;
    const check = checkPackUrl(url);
    if (!check.ok) return fail(check.reason);
    return writePack({ user, server }, { url: check.url, sha1: createHash("sha1").update(data).digest("hex"), required: !!input.required, prompt: cleanPrompt(input.prompt ?? "") }, "upload");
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

/* ───────────── Log diagnosis: accept the EULA ───────────── */

/** Writes eula=true to /eula.txt (other lines of the file are kept). */
export async function acceptEula(serverId: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "files");
    if (server.edition === "BEDROCK") return fail("Bedrock servers don't use an EULA file");
    const store = fileStore(server);
    const text = await store.read("/eula.txt").catch(() => "");
    await store.write("/eula.txt", updateProperties(text, { eula: "true" }));
    await audit(user.id, "server.tool", { type: "server", id: serverId }, { tool: "eula.accept" });
    await logActivity(serverId, user.id, "file.write", "/eula.txt");
    return ok(undefined, "EULA accepted, start the server");
  });
}

/* ───────────── Minecraft tools: player lookup ───────────── */

export type PlayerProfile = { name: string; uuid: string; uuidDashed: string; offlineUuid: string };

// Every customer shares the panel's IP with Mojang's rate limit, so answers are kept for a few minutes.
const PROFILE_TTL_MS = 10 * 60_000;
const PROFILE_CACHE_MAX = 200;
const profileCache = new Map<string, { at: number; value: PlayerProfile }>();
// Unknown names and failed lookups are remembered for a minute so one user can't hammer Mojang with made-up names.
const MISS_TTL_MS = 60_000;
const missCache = new Map<string, { at: number; message: string }>();

export async function lookupPlayer(serverId: string, name: string): Promise<ActionResult<PlayerProfile>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "consoleView");
    if (server.edition === "BEDROCK") return fail("Player lookup is for Java accounts");
    const typed = String(name ?? "").trim();
    if (!isValidMcName(typed)) return fail("Minecraft names are 2–16 letters, numbers or underscores");
    const key = typed.toLowerCase();
    const hit = profileCache.get(key);
    if (hit && Date.now() - hit.at < PROFILE_TTL_MS) return ok(hit.value);
    const miss = missCache.get(key);
    if (miss && Date.now() - miss.at < MISS_TTL_MS) return fail(miss.message);
    const remember = (message: string): ActionResult<PlayerProfile> => {
      if (missCache.size >= PROFILE_CACHE_MAX) missCache.clear();
      missCache.set(key, { at: Date.now(), message });
      return fail(message);
    };
    let res: Response;
    try {
      res = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(typed)}`, { signal: AbortSignal.timeout(5000), headers: { Accept: "application/json" } });
    } catch {
      return remember("Mojang did not answer in time, try again in a moment");
    }
    if (res.status === 204 || res.status === 404) return remember(`No Java account is called “${typed}”`);
    if (res.status === 429) return remember("Mojang is limiting lookups right now, try again in a minute");
    if (!res.ok) return remember("Mojang's lookup service is unavailable, try again shortly");
    const json = (await res.json().catch(() => null)) as { id?: unknown; name?: unknown } | null;
    const dashed = typeof json?.id === "string" ? formatUuid(json.id) : null;
    if (!json || !dashed || typeof json.name !== "string" || !isValidMcName(json.name)) return fail("Mojang sent an unexpected answer, try again shortly");
    const value: PlayerProfile = { name: json.name, uuid: dashed.replace(/-/g, ""), uuidDashed: dashed, offlineUuid: offlineUuid(json.name) };
    if (profileCache.size >= PROFILE_CACHE_MAX) profileCache.clear();
    profileCache.set(key, { at: Date.now(), value });
    return ok(value);
  });
}

/* ───────────── Minecraft tools: smart restart ───────────── */

// One countdown per server. Lives in this process only, so a panel restart mid-countdown simply cancels it.
const restarting = new Set<string>();
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function runSmartRestart(serverId: string, userId: string, steps: RestartStep[], total: number, startedStamp: number | null) {
  const startedAt = Date.now();
  try {
    for (const step of steps) {
      await sleep(startedAt + step.atSeconds * 1000 - Date.now());
      await sendCommand(serverId, step.command);
    }
    await sleep(startedAt + total * 1000 + SAVE_SETTLE_MS - Date.now());
    const row = await prisma.server.findUnique({ where: { id: serverId }, select: { status: true, lastStartedAt: true } });
    if (!row || (row.status !== "RUNNING" && row.status !== "STARTING")) {
      await logActivity(serverId, userId, "power.restart", "Smart restart cancelled, the server was stopped meanwhile");
      return;
    }
    // someone restarted it by hand during the countdown: it already restarted, don't do it twice
    if ((row.lastStartedAt?.getTime() ?? null) !== startedStamp) {
      await logActivity(serverId, userId, "power.restart", "Smart restart skipped, the server was restarted meanwhile");
      return;
    }
    await powerServer(serverId, "restart");
    await logActivity(serverId, userId, "power.restart", "Smart restart finished");
  } catch (err) {
    console.error("[smart-restart]", err);
    await logActivity(serverId, userId, "power.restart", "Smart restart stopped early").catch(() => undefined);
  } finally {
    restarting.delete(serverId);
  }
}

/** Warns players in game, saves the world, then restarts. Returns at once; the countdown runs in the background. */
export async function smartRestart(serverId: string, secondsWarning = 30): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, powerPermission("restart"));
    if (server.status !== "RUNNING") return fail("The server isn't running. Use Start instead.");
    if (restarting.has(serverId)) return fail("A restart countdown is already running for this server");
    const seconds = clampWarning(secondsWarning);
    // Bedrock has no save-all, its world is written continuously.
    const steps = restartSteps(seconds).filter((s) => server.edition !== "BEDROCK" || s.command !== "save-all");
    restarting.add(serverId);
    void runSmartRestart(serverId, user.id, steps, seconds, server.lastStartedAt?.getTime() ?? null);
    await audit(user.id, "server.tool", { type: "server", id: serverId }, { tool: "restart.smart", seconds });
    await logActivity(serverId, user.id, "power.restart", `Smart restart started, ${seconds}s warning`);
    return ok(undefined, `Restarting in ${seconds} seconds, players are being warned in game`);
  });
}
