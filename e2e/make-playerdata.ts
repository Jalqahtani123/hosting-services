/**
 * Writes a realistic modern-format (DataVersion 4189 / 1.21.4) player .dat for E2E tests.
 *   npx tsx e2e/make-playerdata.ts <serverDir> <uuid> <name>
 */
import fs from "node:fs";
import path from "node:path";
import { nbt, writeNbt, type CompoundTag, type NbtRoot, type Tag } from "../src/lib/nbt";

function item(slot: number, id: string, count: number, components: Record<string, Tag> = {}): CompoundTag {
  const c: Record<string, Tag> = { Slot: nbt.byte(slot), id: nbt.string(id), count: nbt.int(count) };
  if (Object.keys(components).length) c.components = nbt.compound(components);
  return nbt.compound(c);
}

const enchants = (levels: Record<string, number>): Record<string, Tag> => ({
  "minecraft:enchantments": nbt.compound({ levels: nbt.compound(Object.fromEntries(Object.entries(levels).map(([k, v]) => [k, nbt.int(v)]))) }),
});

export function buildPlayerRoot(): NbtRoot {
  const inventory = nbt.list(
    [
      item(0, "minecraft:netherite_sword", 1, { ...enchants({ "minecraft:sharpness": 5, "minecraft:unbreaking": 3 }), "minecraft:damage": nbt.int(12) }),
      item(1, "minecraft:totem_of_undying", 1),
      item(2, "minecraft:totem_of_undying", 1),
      item(3, "minecraft:enchanted_golden_apple", 12),
      item(4, "minecraft:golden_apple", 64),
      item(5, "minecraft:ender_pearl", 16),
      item(6, "minecraft:end_crystal", 64),
      item(9, "minecraft:obsidian", 64),
      item(10, "minecraft:cooked_beef", 64),
      item(100, "minecraft:netherite_boots", 1, enchants({ "minecraft:protection": 4, "minecraft:feather_falling": 4 })),
      item(101, "minecraft:netherite_leggings", 1, enchants({ "minecraft:protection": 4 })),
      item(102, "minecraft:netherite_chestplate", 1, enchants({ "minecraft:protection": 4 })),
      item(103, "minecraft:netherite_helmet", 1, { ...enchants({ "minecraft:protection": 4 }), "minecraft:custom_name": nbt.string('{"text":"Crown"}') }),
      item(-106, "minecraft:shield", 1),
    ],
    10,
  );
  const ender = nbt.list(
    [item(0, "minecraft:diamond_block", 64), item(1, "minecraft:netherite_ingot", 9), item(13, "minecraft:elytra", 1, enchants({ "minecraft:mending": 1 }))],
    10,
  );
  return {
    name: "",
    value: nbt.compound({
      DataVersion: nbt.int(4189),
      Health: nbt.float(20),
      foodLevel: nbt.int(20),
      XpLevel: nbt.int(30),
      playerGameType: nbt.int(0),
      Dimension: nbt.string("minecraft:overworld"),
      Pos: nbt.list([nbt.double(0.5), nbt.double(64), nbt.double(0.5)]),
      UUID: nbt.intArray([1, 2, 3, 4]),
      SelectedItemSlot: nbt.int(0),
      Inventory: inventory,
      EnderItems: ender,
    }),
  };
}

function main() {
  const [serverDir, uuid, name] = process.argv.slice(2);
  if (!serverDir || !uuid || !name) {
    console.error("usage: npx tsx e2e/make-playerdata.ts <serverDir> <uuid> <name>");
    process.exit(1);
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uuid)) throw new Error("uuid must be dashed hex");
  const dir = path.join(serverDir, "world", "playerdata");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${uuid}.dat`), writeNbt(buildPlayerRoot(), { gzip: true }));
  const cachePath = path.join(serverDir, "usercache.json");
  let cache: { name: string; uuid: string; expiresOn?: string }[] = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    if (Array.isArray(parsed)) cache = parsed;
  } catch {
    // no cache yet
  }
  cache = cache.filter((e) => e.uuid !== uuid);
  cache.push({ name, uuid, expiresOn: "2099-01-01 00:00:00 +0000" });
  fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2) + "\n");
  console.log(`wrote ${path.join(dir, uuid + ".dat")} and usercache entry for ${name}`);
}

if (process.argv[1] && /make-playerdata\.[cm]?[jt]s$/.test(process.argv[1])) main();
