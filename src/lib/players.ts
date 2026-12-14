import "server-only";
import type { Server } from "@prisma/client";
import { fileStore } from "./files";
import { offlineUuid } from "./uuid";

export type PlayerEntry = { uuid: string; name: string; level?: number; reason?: string; created?: string };
export type PlayerLists = { whitelist: PlayerEntry[]; ops: PlayerEntry[]; banned: PlayerEntry[] };

const FILES = { whitelist: "/whitelist.json", ops: "/ops.json", banned: "/banned-players.json" } as const;

async function readList(server: Server, file: string): Promise<PlayerEntry[]> {
  try {
    const parsed = JSON.parse(await fileStore(server).read(file));
    return Array.isArray(parsed) ? parsed.filter((p) => p && typeof p.name === "string") : [];
  } catch {
    return [];
  }
}

export async function readPlayerLists(server: Server): Promise<PlayerLists> {
  const [whitelist, ops, banned] = await Promise.all([readList(server, FILES.whitelist), readList(server, FILES.ops), readList(server, FILES.banned)]);
  return { whitelist, ops, banned };
}

/** Real account UUID from Mojang; falls back to the offline UUID for cracked servers. */
export async function lookupUuid(name: string, onlineMode: boolean): Promise<{ uuid: string; name: string }> {
  if (!onlineMode) return { uuid: offlineUuid(name), name };
  const res = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(8000) });
  if (res.status === 404 || res.status === 204) throw new Error(`No Minecraft account is called “${name}”`);
  if (!res.ok) throw new Error("Couldn't reach Mojang to look up that player — start the server and try again");
  const j = (await res.json()) as { id: string; name: string };
  const id = j.id;
  return { uuid: `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`, name: j.name };
}

/** Edits the JSON lists directly (used while the server is offline — when online we send commands instead). */
export async function editListOffline(
  server: Server,
  list: keyof typeof FILES,
  op: "add" | "remove",
  player: { uuid: string; name: string },
  reason?: string,
) {
  const entries = await readList(server, FILES[list]);
  const without = entries.filter((e) => e.name.toLowerCase() !== player.name.toLowerCase());
  let next: PlayerEntry[] = without;
  if (op === "add") {
    const now = new Date().toISOString().replace("T", " ").replace(/\.\d+Z$/, " +0000");
    const entry: PlayerEntry & Record<string, unknown> =
      list === "ops"
        ? { uuid: player.uuid, name: player.name, level: 4, bypassesPlayerLimit: false }
        : list === "banned"
          ? { uuid: player.uuid, name: player.name, created: now, source: "Hosting panel", expires: "forever", reason: reason || "Banned by an operator." }
          : { uuid: player.uuid, name: player.name };
    next = [...without, entry];
  }
  await fileStore(server).write(FILES[list], JSON.stringify(next, null, 2) + "\n");
}
