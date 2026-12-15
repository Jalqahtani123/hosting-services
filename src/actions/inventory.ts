"use server";

import { z } from "zod";
import { requireUser } from "@/lib/session";
import { assertServerPerm } from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { audit } from "@/lib/audit";
import { ok, safe, type ActionResult } from "@/lib/action";
import { applyInventoryOp, listInventoryPlayers, readInventory, restoreInventoryBackup, type InvPlayer, type PlayerInventory } from "@/lib/player-inventory";
import type { InvOp } from "@/lib/nbt-inventory";

const section = z.enum(["inventory", "ender"]);
const slotRef = z.object({ section, slot: z.number().int().min(-106).max(103) });
const opSchema: z.ZodType<InvOp> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("set"), section, slot: z.number().int().min(-106).max(103), id: z.string().min(1).max(128), count: z.number().int().min(1).max(64) }),
  z.object({ kind: z.literal("clear"), section, slot: z.number().int().min(-106).max(103) }),
  z.object({ kind: z.literal("move"), from: slotRef, to: slotRef }),
  z.object({ kind: z.literal("clearSection"), section }),
]);

export async function listInventoryPlayersAction(serverId: string): Promise<ActionResult<InvPlayer[]>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "inventory");
    return ok(await listInventoryPlayers(server));
  });
}

export async function getInventory(serverId: string, uuid: string): Promise<ActionResult<PlayerInventory>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "inventory");
    return ok(await readInventory(server, uuid));
  });
}

function describe(op: InvOp): string {
  switch (op.kind) {
    case "set":
      return `set ${op.section} slot ${op.slot} to ${op.count}x ${op.id}`;
    case "clear":
      return `cleared ${op.section} slot ${op.slot}`;
    case "move":
      return `moved ${op.from.section}:${op.from.slot} to ${op.to.section}:${op.to.slot}`;
    case "clearSection":
      return op.section === "ender" ? "cleared the ender chest" : "cleared the inventory";
  }
}

/** Single entry point for setSlot / clearSlot / moveSlot / clearInventory / clearEnderChest. */
export async function editInventory(serverId: string, uuid: string, rawOp: InvOp): Promise<ActionResult<PlayerInventory>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "inventory");
    const op = opSchema.parse(rawOp);
    const { data, player } = await applyInventoryOp(server, uuid, op);
    const text = describe(op);
    await logActivity(serverId, user.id, "player.inventory", `${player.name}: ${text}`);
    await audit(user.id, "PLAYER_INVENTORY_EDITED", { type: "server", id: serverId }, { uuid: data.uuid, player: player.name, op: op.kind, detail: text, wasOnline: player.online });
    return ok(data, player.online ? `Inventory updated — ${player.name} was kicked so the change sticks` : "Inventory updated");
  });
}

export async function setInventorySlot(serverId: string, uuid: string, sec: "inventory" | "ender", slot: number, id: string, count: number) {
  return editInventory(serverId, uuid, { kind: "set", section: sec, slot, id, count });
}
export async function clearInventorySlot(serverId: string, uuid: string, sec: "inventory" | "ender", slot: number) {
  return editInventory(serverId, uuid, { kind: "clear", section: sec, slot });
}
export async function moveInventorySlot(serverId: string, uuid: string, from: { section: "inventory" | "ender"; slot: number }, to: { section: "inventory" | "ender"; slot: number }) {
  return editInventory(serverId, uuid, { kind: "move", from, to });
}
export async function clearInventory(serverId: string, uuid: string) {
  return editInventory(serverId, uuid, { kind: "clearSection", section: "inventory" });
}
export async function clearEnderChest(serverId: string, uuid: string) {
  return editInventory(serverId, uuid, { kind: "clearSection", section: "ender" });
}

export async function restoreBackup(serverId: string, uuid: string): Promise<ActionResult<PlayerInventory>> {
  return safe(async () => {
    const user = await requireUser();
    const { server } = await assertServerPerm(serverId, user, "inventory");
    const { data, player } = await restoreInventoryBackup(server, uuid);
    await logActivity(serverId, user.id, "player.inventory", `${player.name}: restored .bak backup`);
    await audit(user.id, "PLAYER_INVENTORY_EDITED", { type: "server", id: serverId }, { uuid: data.uuid, player: player.name, op: "restore", wasOnline: player.online });
    return ok(data, "Backup restored");
  });
}
