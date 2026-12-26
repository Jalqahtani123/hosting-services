import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import type { Prisma, PrismaClient, ServerStatus } from "@prisma/client";
import { prisma } from "./prisma";
import { serverDataDir } from "./server-paths";
import { DEFAULT_PROPERTIES, clampMaxPlayers, parseProperties, updateProperties } from "./properties";
import { parsePresetItems } from "./catalog";
import { applyPortLock, lockedPortProperties } from "./port-lock";
import { dockerPing, rconPassword } from "./provisioner/docker";
import { isProxy } from "./minecraft";
import { generateForwardingSecret } from "./proxy-secret";
import { BUNGEECORD_CONFIG_FILE, VELOCITY_CONFIG_FILE, VELOCITY_SECRET_FILE, planProxyFiles } from "./proxy-config";
import { readIfExists, writeProxyFiles } from "./proxy-fs";
import { adoptReportedPort, customerRangeForNode, pickCustomerPortPair, portPoolConfig } from "./ports";
import { syncDiscordRole } from "./discord-roles";
import { removeServerDns } from "./dns";
import { validateSubdomain } from "./subdomain-rules";
import { craftyConfigured } from "./crafty";
import { notifyUser } from "./notify";
import { clearTelemetryHistory, recordTelemetry } from "./telemetry-history";
import { emptyTelemetry, getProvisioner, usesLocalFiles, type PowerAction, type ServerWithNode, type Telemetry } from "./provisioner";

type Db = PrismaClient | Prisma.TransactionClient;

export async function loadServer(id: string): Promise<ServerWithNode> {
  return prisma.server.findUniqueOrThrow({ where: { id }, include: { node: true, preset: true } });
}

/** Lowest free Java port + its paired Bedrock UDP port on the node (call inside the checkout transaction). */
/**
 * Customer port pair (Java TCP + Bedrock UDP) from the customer pool only (default 25600–25699 / 19160–19259).
 * Call inside the checkout's serializable transaction; `extraUsed` lets callers add ports seen live
 * (Crafty, Docker) so a port bound outside the database is never handed out.
 */
export async function allocatePorts(
  db: Db,
  nodeId: string,
  preferred?: number,
  extraUsed: { tcp?: Iterable<number>; udp?: Iterable<number> } = {},
): Promise<{ port: number; bedrockPort: number }> {
  const node = await db.node.findUniqueOrThrow({ where: { id: nodeId } });
  const pool = portPoolConfig();
  const range = customerRangeForNode(node, pool);
  if (!range) throw new Error(`Node ${node.name} has no ports inside the customer pool ${pool.start}-${pool.end}`);
  const rows = await db.server.findMany({ where: { port: { not: null }, OR: [{ nodeId }, { nodeId: null }] }, select: { port: true, bedrockPort: true } });
  const used = new Set<number>([...rows.map((r) => r.port!), ...(extraUsed.tcp ?? [])]);
  const usedUdp = new Set<number>([...rows.filter((r) => r.bedrockPort).map((r) => r.bedrockPort!), ...(extraUsed.udp ?? [])]);
  const pair = pickCustomerPortPair(used, usedUdp, range, pool, preferred);
  if (!pair) throw new Error(`No free customer ports left on ${node.name} (${range.from}-${range.to})`);
  return pair;
}

export { validateSubdomain };

export async function subdomainAvailable(name: string, excludeServerId?: string, max?: number): Promise<{ available: boolean; reason?: string }> {
  const invalid = validateSubdomain(name, max);
  if (invalid) return { available: false, reason: invalid };
  const taken = await prisma.server.findFirst({ where: { subdomain: name, ...(excludeServerId ? { id: { not: excludeServerId } } : {}) } });
  return taken ? { available: false, reason: "Already taken." } : { available: true };
}

/** Writes eula, server.properties and preset files into the local server directory. */
export async function prepareLocalFiles(server: ServerWithNode) {
  const dir = serverDataDir(server);
  if (server.software === "BEDROCK") return prepareBedrockFiles(server, dir);
  if (isProxy(server.software)) return prepareProxyFiles(server, dir);
  await fs.mkdir(path.join(dir, server.software === "FORGE" || server.software === "FABRIC" || server.software === "NEOFORGE" ? "mods" : "plugins"), { recursive: true });
  await fs.writeFile(path.join(dir, "eula.txt"), "# Accepted via hosting panel\neula=true\n");

  const propsPath = path.join(dir, "server.properties");
  const stored = await fs.readFile(propsPath, "utf8").catch(() => null);
  const existing = stored ?? DEFAULT_PROPERTIES;
  const updates: Record<string, string> = {
    ...lockedPortProperties(server),
    // No hosting branding: a new server starts with the stock MOTD (and no server-icon.png); the customer edits both.
    motd: parseProperties(existing).motd ?? "A Minecraft Server",
    "broadcast-rcon-to-ops": "false",
  };
  if (server.provisioner === "DOCKER") {
    Object.assign(updates, { "enable-rcon": "true", "rcon.port": "25575", "rcon.password": rconPassword(server.id), "enable-query": "true" });
  }

  const preset = server.preset;
  if (preset) {
    const presetProps = (preset.properties ?? {}) as Record<string, string | number | boolean>;
    for (const [k, v] of Object.entries(presetProps)) updates[k] = String(v);
    const items = parsePresetItems(preset.items);
    for (const item of items.filter((i) => i.kind === "CONFIG" && i.path && i.content)) {
      if (item.path === "server.properties.preset") Object.assign(updates, parseProperties(item.content!));
      else {
        const target = path.resolve(dir, "." + path.posix.normalize("/" + item.path!));
        if (!target.startsWith(dir + path.sep)) continue;
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, item.content!);
      }
    }
    await fs.writeFile(
      path.join(dir, ".preset-manifest.json"),
      JSON.stringify({ preset: preset.name, installedAt: new Date().toISOString(), items: items.map(({ kind, name, modrinth, url }) => ({ kind, name, modrinth, url })) }, null, 2),
    );
  }
  // max-players: a fresh server gets exactly its enforced value; later re-writes can only go lower (never above it)
  if (server.maxPlayers) {
    const requested = updates["max-players"] ?? (stored ? parseProperties(existing)["max-players"] : undefined);
    updates["max-players"] = String(requested === undefined ? server.maxPlayers : clampMaxPlayers(requested, server.maxPlayers));
  }
  await fs.writeFile(propsPath, updateProperties(existing, updates));
  for (const f of ["ops.json", "whitelist.json", "banned-players.json", "banned-ips.json"]) {
    await fs.writeFile(path.join(dir, f), "[]\n", { flag: "wx" }).catch(() => undefined);
  }
}

/**
 * Proxies (Velocity / BungeeCord) have no eula.txt, server.properties, world or mods. A missing config is generated once
 * (with a server-side forwarding secret for Velocity); an existing one only gets its bind / host line re-patched, so
 * customer edits survive. The secret is never logged.
 */
async function prepareProxyFiles(server: ServerWithNode, dir: string) {
  const software = server.software as "VELOCITY" | "BUNGEECORD";
  await fs.mkdir(path.join(dir, "plugins"), { recursive: true });
  const names = software === "VELOCITY" ? [VELOCITY_CONFIG_FILE, VELOCITY_SECRET_FILE] : [BUNGEECORD_CONFIG_FILE];
  const existing: Record<string, string | null> = {};
  // Only ENOENT means "missing"; EACCES / EIO fail loudly instead of regenerating over a file we couldn't read.
  for (const n of names) existing[n] = await readIfExists(path.join(dir, n));
  const planned = planProxyFiles(software, existing, { maxPlayers: server.maxPlayers ?? undefined, secret: generateForwardingSecret() });
  // The secret is written with flag "wx": an existing forwarding.secret is never overwritten.
  await writeProxyFiles(dir, planned);
}

/**
 * Bedrock Dedicated Server (itzg/minecraft-bedrock-server): server.properties uses `server-name` instead of a Java MOTD, the
 * container publishes UDP only and the image regenerates SERVER_NAME / MAX_PLAYERS from env on every boot. max-players can
 * only go lower than the purchased value, same as Java.
 */
async function prepareBedrockFiles(server: ServerWithNode, dir: string) {
  await fs.mkdir(dir, { recursive: true });
  const propsPath = path.join(dir, "server.properties");
  const stored = await fs.readFile(propsPath, "utf8").catch(() => null);
  const existing = stored ?? "";
  const updates: Record<string, string> = { "server-name": parseProperties(existing)["server-name"] ?? server.name, ...lockedPortProperties(server) };
  if (server.maxPlayers) {
    const requested = stored ? parseProperties(existing)["max-players"] : undefined;
    updates["max-players"] = String(requested === undefined ? server.maxPlayers : clampMaxPlayers(requested, server.maxPlayers));
  }
  await fs.writeFile(propsPath, updateProperties(existing, updates));
}

/** Puts the assigned port back in server.properties before every start / restart, whatever the customer edited. Never blocks a start. */
async function enforcePortLockOnDisk(server: ServerWithNode) {
  try {
    if (isProxy(server.software)) return prepareProxyFiles(server, serverDataDir(server));
    const file = path.join(serverDataDir(server), "server.properties");
    const text = await fs.readFile(file, "utf8").catch(() => null);
    if (text === null) return;
    const fixed = applyPortLock(text, server);
    if (fixed !== text) await fs.writeFile(file, fixed);
  } catch (err) {
    console.error("[servers] port lock skipped", err);
  }
}

/** Installs the server on its backend and boots it. Safe to run in the background. */
export async function provisionServer(serverId: string, { start = true } = {}) {
  const server = await loadServer(serverId);
  try {
    await prisma.server.update({ where: { id: serverId }, data: { status: "INSTALLING" } });
    if (usesLocalFiles(server.provisioner)) await prepareLocalFiles(server);
    const result = await getProvisioner(server.provisioner).install(server);
    const updated = await prisma.server.update({
      where: { id: serverId },
      data: {
        status: "STOPPED",
        containerId: result.containerId ?? server.containerId,
        pterodactylId: result.pterodactylId ?? server.pterodactylId,
        pterodactylUuid: result.pterodactylUuid ?? server.pterodactylUuid,
        numericIp: result.numericIp ?? server.numericIp,
        craftyId: result.craftyId ?? server.craftyId,
        craftyNodeId: result.craftyNodeId ?? server.craftyNodeId,
        port: adoptReportedPort(server.port, result.port),
        startupDirty: false,
      },
      include: { node: true, preset: true },
    });
    if (start) await powerServer(updated.id, "start");
    // "Your server is ready" bell notification (no email: the order confirmation already went out).
    await notifyUser(updated.ownerId, { title: `✅ ${updated.name} is ready`, body: start ? "Your server finished installing and is starting up." : "Your server finished installing. Press Start when you are ready.", level: "success", link: `/dashboard/servers/${updated.id}`, serverId: updated.id, email: false }).catch(() => undefined);
  } catch (err) {
    console.error(`[provision] ${serverId} failed`, err);
    await prisma.server.update({ where: { id: serverId }, data: { status: "CRASHED" } });
    throw err;
  }
}

export async function powerServer(serverId: string, action: PowerAction): Promise<ServerStatus> {
  let server = await loadServer(serverId);
  if (server.status === "SUSPENDED" && action !== "stop" && action !== "kill") throw new Error("Server is suspended");
  if (server.status === "INSTALLING") throw new Error("Server is still installing");
  const adapter = getProvisioner(server.provisioner);
  if (server.startupDirty && (action === "start" || action === "restart")) {
    if (usesLocalFiles(server.provisioner)) await prepareLocalFiles(server);
    const res = await adapter.applyStartup(server);
    server = await prisma.server.update({
      where: { id: serverId },
      data: { startupDirty: false, ...(res && res.containerId ? { containerId: res.containerId } : {}) },
      include: { node: true, preset: true },
    });
  }
  if ((action === "start" || action === "restart") && usesLocalFiles(server.provisioner)) await enforcePortLockOnDisk(server);
  const status = await adapter.power(server, action);
  await prisma.server.update({
    where: { id: serverId },
    data: {
      status: server.status === "SUSPENDED" ? "SUSPENDED" : status,
      // what the owner wants — the crash watchdog only restarts servers that should be running
      desiredRunning: action === "start" || action === "restart",
      ...(action === "start" || action === "restart" ? { lastStartedAt: new Date() } : {}),
    },
  });
  return status;
}

export async function serverTelemetry(serverId: string): Promise<Telemetry> {
  const server = await loadServer(serverId);
  if (server.status === "INSTALLING" || server.status === "TERMINATED" || server.status === "ARCHIVED") {
    return emptyTelemetry(server.status, server.ramGb);
  }
  const t = await getProvisioner(server.provisioner).telemetry(server);
  if (server.status !== "SUSPENDED" && t.status !== server.status && server.provisioner !== "EXTERNAL") {
    await prisma.server.update({ where: { id: serverId }, data: { status: t.status } });
  }
  const shown: Telemetry = server.status === "SUSPENDED" ? { ...t, status: "SUSPENDED" } : t;
  recordTelemetry(serverId, shown);
  return shown;
}

/** Sends a console command. Resolves with the command's own output when the runtime returns it (RCON), otherwise undefined. */
export async function sendCommand(serverId: string, command: string): Promise<string | undefined> {
  const server = await loadServer(serverId);
  const output = await getProvisioner(server.provisioner).command(server, command);
  // "/stop" from the console is the owner turning the server off — not a crash for the watchdog.
  if (/^\/?(stop|end)\s*$/i.test(command.trim())) await prisma.server.update({ where: { id: serverId }, data: { desiredRunning: false } });
  return typeof output === "string" ? output : undefined;
}

/**
 * Suspends a server and stops its runtime. With `onlyExpiredTrial` the suspension is a conditional claim (still a trial, trial
 * time up, not already suspended), so a Keep Server conversion that wins the race is never suspended. Returns false when the
 * claim lost; the provisioner is then not touched.
 */
export async function suspendServer(serverId: string, reason: string, opts: { onlyExpiredTrial?: Date } = {}): Promise<boolean> {
  const server = await loadServer(serverId);
  if (opts.onlyExpiredTrial) {
    const claimed = await prisma.server.updateMany({
      where: { id: serverId, isTrial: true, status: { notIn: ["SUSPENDED", "TERMINATED", "ARCHIVED"] }, trialEndsAt: { not: null, lte: opts.onlyExpiredTrial } },
      data: { status: "SUSPENDED", suspendedReason: reason, desiredRunning: false },
    });
    if (claimed.count !== 1) return false;
  }
  try {
    if (server.status === "RUNNING" || server.status === "STARTING") await getProvisioner(server.provisioner).power(server, "stop");
  } catch (err) {
    console.error("[suspend] stop failed", err);
  }
  if (!opts.onlyExpiredTrial) await prisma.server.update({ where: { id: serverId }, data: { status: "SUSPENDED", suspendedReason: reason, desiredRunning: false } });
  return true;
}

export async function unsuspendServer(serverId: string) {
  await prisma.server.update({ where: { id: serverId }, data: { status: "STOPPED", suspendedReason: null } });
}

/** Destroys the runtime, deletes local files and releases the port / subdomain. */
export async function terminateServer(serverId: string) {
  const server = await loadServer(serverId);
  clearTelemetryHistory(serverId);
  try {
    await getProvisioner(server.provisioner).destroy(server);
  } catch (err) {
    console.error("[terminate] destroy failed", err);
  }
  if (usesLocalFiles(server.provisioner)) await fs.rm(serverDataDir(server), { recursive: true, force: true }).catch(() => undefined);
  await removeServerDns(server);
  await prisma.server.update({
    where: { id: serverId },
    data: {
      status: "TERMINATED",
      billingState: "DELETED",
      deletedAt: new Date(),
      desiredRunning: false,
      subdomain: null,
      port: null,
      bedrockPort: null,
      containerId: null,
      groupId: null,
      craftyId: null,
      craftyNodeId: null,
      dnsARecordId: null,
      dnsSrvRecordId: null,
      dnsStatus: null,
    },
  });
  clearTelemetryHistory(serverId); // again: a read that was in flight during the teardown must not leave history behind
  void syncDiscordRole(server.ownerId);
}

export type ProvisioningVerdict = { ok: true } | { ok: false; reason: string };

/**
 * Pure readiness decision (unit-tested). DOCKER nodes need a reachable Docker daemon (the socket mounted into the panel);
 * CRAFTY nodes (owner network only) need CRAFTY_URL + CRAFTY_API_TOKEN. Crafty settings never gate a Docker order.
 */
export function evaluateProvisioning(
  node: { provisioner: string; name?: string } | null | undefined,
  env: { craftyConfigured: boolean; dockerReachable: boolean },
): ProvisioningVerdict {
  if (!node) return { ok: false, reason: "No hosting node is available" };
  if (node.provisioner === "DOCKER" && !env.dockerReachable) {
    return { ok: false, reason: "Server provisioning is temporarily unavailable: the Docker daemon is not reachable (mount /var/run/docker.sock into the panel container)." };
  }
  if (node.provisioner === "CRAFTY" && !env.craftyConfigured) {
    return { ok: false, reason: "Server provisioning is temporarily unavailable: Crafty Controller is not connected (set CRAFTY_URL and CRAFTY_API_TOKEN)." };
  }
  if (node.provisioner === "EXTERNAL") return { ok: false, reason: "This node is listing-only and cannot provision new servers." };
  return { ok: true };
}

/** Can an order on this node be provisioned right now? (checked by checkout before taking payment) */
export async function provisioningReady(node: { provisioner: string; name?: string } | null | undefined): Promise<ProvisioningVerdict> {
  const dockerReachable = node?.provisioner === "DOCKER" ? await dockerPing() : true;
  return evaluateProvisioning(node, { craftyConfigured: craftyConfigured(), dockerReachable });
}
