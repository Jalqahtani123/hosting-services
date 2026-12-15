import "server-only";
import type { Server } from "@prisma/client";
import { fileStore } from "./files";
import { parseProperties } from "./properties";
import { readPlayerLists } from "./players";
import { getProvisioner } from "./provisioner";
import { sendCommand, loadServer } from "./servers";
import { readNbt, writeNbt, type NbtRoot } from "./nbt";
import { applyOp, inventoryDto, type InvOp, type InventoryDto } from "./nbt-inventory";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type InvPlayer = { uuid: string; name: string; online: boolean; hasData: boolean };
export type PlayerInventory = InventoryDto & { uuid: string; name: string; online: boolean; hasBackup: boolean };

export const NO_DATA_ERROR = "Player hasn't joined this world yet";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function assertUuid(uuid: string): string {
  if (typeof uuid !== "string" || !UUID_RE.test(uuid)) throw new Error("Invalid player UUID");
  return uuid.toLowerCase();
}

export async function worldDir(server: Server): Promise<string> {
  const text = await fileStore(server)
    .read("/server.properties")
    .catch(() => "");
  const level = parseProperties(text)["level-name"]?.trim();
  const safe = level && /^[\w .-]+$/.test(level) && !level.includes("..") ? level : "world";
  return `/${safe}/playerdata`;
}

async function onlineNames(server: Server): Promise<string[]> {
  if (server.status !== "RUNNING") return [];
  try {
    const t = await getProvisioner(server.provisioner).telemetry(await loadServer(server.id));
    return t.playerNames;
  } catch {
    return [];
  }
}

async function readJsonList(server: Server, file: string): Promise<{ uuid?: string; name?: string }[]> {
  try {
    const parsed = JSON.parse(await fileStore(server).read(file));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Every player this server knows about: usercache + ops + whitelist + bans + saved playerdata files. */
export async function listInventoryPlayers(server: Server): Promise<InvPlayer[]> {
  const store = fileStore(server);
  const dir = await worldDir(server);
  const [cache, lists, files, online] = await Promise.all([
    readJsonList(server, "/usercache.json"),
    readPlayerLists(server),
    store.list(dir).catch(() => []),
    onlineNames(server),
  ]);
  const names = new Map<string, string>();
  const known = new Set<string>();
  for (const e of [...cache, ...lists.ops, ...lists.whitelist, ...lists.banned]) {
    if (typeof e.uuid === "string" && UUID_RE.test(e.uuid) && typeof e.name === "string" && e.name) {
      const id = e.uuid.toLowerCase();
      known.add(id);
      if (!names.has(id)) names.set(id, e.name);
    }
  }
  const withData = new Set<string>();
  for (const f of files) {
    const m = /^([0-9a-f-]{36})\.dat$/i.exec(f.name);
    if (m && UUID_RE.test(m[1]) && !f.isDir) {
      withData.add(m[1].toLowerCase());
      known.add(m[1].toLowerCase());
    }
  }
  const onlineSet = new Set(online.map((n) => n.toLowerCase()));
  const out: InvPlayer[] = [...known].map((uuid) => {
    const name = names.get(uuid) ?? uuid;
    return { uuid, name, online: onlineSet.has(name.toLowerCase()), hasData: withData.has(uuid) };
  });
  return out.sort((a, b) => Number(b.online) - Number(a.online) || Number(b.hasData) - Number(a.hasData) || a.name.localeCompare(b.name));
}

async function resolvePlayer(server: Server, uuid: string): Promise<InvPlayer> {
  const all = await listInventoryPlayers(server);
  return all.find((p) => p.uuid === uuid) ?? { uuid, name: uuid, online: false, hasData: false };
}

/** Serializes edits per player so two clicks never interleave their read/modify/write cycles. */
const locks = new Map<string, Promise<unknown>>();
async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  locks.set(key, next);
  try {
    return await next;
  } finally {
    if (locks.get(key) === next) locks.delete(key);
  }
}

async function readDat(server: Server, dir: string, file: string): Promise<Buffer | null> {
  try {
    return await fileStore(server).readBinary(`${dir}/${file}`);
  } catch {
    return null;
  }
}

async function flushIfRunning(server: Server) {
  if (server.status !== "RUNNING") return;
  await sendCommand(server.id, "save-all").catch(() => undefined);
  await sleep(1000);
}

export async function readInventory(server: Server, uuidIn: string): Promise<PlayerInventory> {
  const uuid = assertUuid(uuidIn);
  const player = await resolvePlayer(server, uuid);
  if (player.online) await flushIfRunning(server);
  const dir = await worldDir(server);
  const buf = await readDat(server, dir, `${uuid}.dat`);
  if (!buf) throw new Error(NO_DATA_ERROR);
  const root = readNbt(buf);
  const hasBackup = (await readDat(server, dir, `${uuid}.dat.bak`)) !== null;
  return { ...inventoryDto(root), uuid, name: player.name, online: player.online, hasBackup };
}

export type MutationResult = { data: PlayerInventory; player: InvPlayer };

/** Kicks the player if online, flushes, backs up the original, applies the change and writes the file. */
export async function mutateInventory(server: Server, uuidIn: string, mutate: (root: NbtRoot) => void): Promise<MutationResult> {
  const uuid = assertUuid(uuidIn);
  return withLock(`${server.id}:${uuid}`, async () => {
    const player = await resolvePlayer(server, uuid);
    if (player.online) {
      await sendCommand(server.id, `kick ${player.name} Updating inventory from web panel`);
      await sleep(1500);
    }
    await flushIfRunning(server);
    const dir = await worldDir(server);
    const original = await readDat(server, dir, `${uuid}.dat`);
    if (!original) throw new Error(NO_DATA_ERROR);
    const root = readNbt(original);
    mutate(root);
    const store = fileStore(server);
    await store.upload(dir, `${uuid}.dat.bak`, original);
    await store.upload(dir, `${uuid}.dat`, writeNbt(root, { gzip: true }));
    return { data: { ...inventoryDto(root), uuid, name: player.name, online: player.online, hasBackup: true }, player };
  });
}

export async function applyInventoryOp(server: Server, uuid: string, op: InvOp): Promise<MutationResult> {
  return mutateInventory(server, uuid, (root) => applyOp(root, op));
}

/** Swaps the .bak back in (the current file becomes the new .bak, so the restore itself can be undone). */
export async function restoreInventoryBackup(server: Server, uuidIn: string): Promise<MutationResult> {
  const uuid = assertUuid(uuidIn);
  return withLock(`${server.id}:${uuid}`, async () => {
    const player = await resolvePlayer(server, uuid);
    if (player.online) {
      await sendCommand(server.id, `kick ${player.name} Restoring inventory from web panel`);
      await sleep(1500);
    }
    await flushIfRunning(server);
    const dir = await worldDir(server);
    const backup = await readDat(server, dir, `${uuid}.dat.bak`);
    if (!backup) throw new Error("There is no backup for this player yet");
    const root = readNbt(backup); // validates before we overwrite anything
    const current = await readDat(server, dir, `${uuid}.dat`);
    const store = fileStore(server);
    if (current) await store.upload(dir, `${uuid}.dat.bak`, current);
    await store.upload(dir, `${uuid}.dat`, backup);
    return { data: { ...inventoryDto(root), uuid, name: player.name, online: player.online, hasBackup: !!current }, player };
  });
}
