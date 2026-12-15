/** Client-safe (no Node imports) part of the inventory model: types, item catalog and optimistic-update helpers. */

export type Section = "inventory" | "ender";

export const SLOT_OFFHAND = -106;
export const ARMOR_SLOTS = [103, 102, 101, 100] as const; // helmet, chestplate, leggings, boots

export type Enchantment = { id: string; level: number };

export function isValidSlot(section: Section, slot: number): boolean {
  if (!Number.isInteger(slot)) return false;
  if (section === "ender") return slot >= 0 && slot <= 26;
  return (slot >= 0 && slot <= 35) || (slot >= 100 && slot <= 103) || slot === SLOT_OFFHAND;
}

/* ───────────── item catalog ───────────── */

const C: [string, string][] = [
  ["mace", "Mace"],
  ["netherite_sword", "Netherite Sword"],
  ["netherite_axe", "Netherite Axe"],
  ["netherite_pickaxe", "Netherite Pickaxe"],
  ["netherite_shovel", "Netherite Shovel"],
  ["netherite_hoe", "Netherite Hoe"],
  ["netherite_helmet", "Netherite Helmet"],
  ["netherite_chestplate", "Netherite Chestplate"],
  ["netherite_leggings", "Netherite Leggings"],
  ["netherite_boots", "Netherite Boots"],
  ["netherite_ingot", "Netherite Ingot"],
  ["netherite_scrap", "Netherite Scrap"],
  ["diamond_sword", "Diamond Sword"],
  ["diamond_axe", "Diamond Axe"],
  ["diamond_pickaxe", "Diamond Pickaxe"],
  ["diamond_shovel", "Diamond Shovel"],
  ["diamond_hoe", "Diamond Hoe"],
  ["diamond_helmet", "Diamond Helmet"],
  ["diamond_chestplate", "Diamond Chestplate"],
  ["diamond_leggings", "Diamond Leggings"],
  ["diamond_boots", "Diamond Boots"],
  ["iron_sword", "Iron Sword"],
  ["iron_axe", "Iron Axe"],
  ["iron_pickaxe", "Iron Pickaxe"],
  ["iron_shovel", "Iron Shovel"],
  ["iron_helmet", "Iron Helmet"],
  ["iron_chestplate", "Iron Chestplate"],
  ["iron_leggings", "Iron Leggings"],
  ["iron_boots", "Iron Boots"],
  ["golden_sword", "Golden Sword"],
  ["stone_sword", "Stone Sword"],
  ["wooden_sword", "Wooden Sword"],
  ["totem_of_undying", "Totem of Undying"],
  ["end_crystal", "End Crystal"],
  ["respawn_anchor", "Respawn Anchor"],
  ["glowstone", "Glowstone"],
  ["obsidian", "Obsidian"],
  ["crying_obsidian", "Crying Obsidian"],
  ["golden_apple", "Golden Apple"],
  ["enchanted_golden_apple", "Enchanted Golden Apple"],
  ["apple", "Apple"],
  ["elytra", "Elytra"],
  ["firework_rocket", "Firework Rocket"],
  ["wind_charge", "Wind Charge"],
  ["ender_pearl", "Ender Pearl"],
  ["ender_eye", "Eye of Ender"],
  ["ender_chest", "Ender Chest"],
  ["shield", "Shield"],
  ["bow", "Bow"],
  ["crossbow", "Crossbow"],
  ["trident", "Trident"],
  ["arrow", "Arrow"],
  ["spectral_arrow", "Spectral Arrow"],
  ["tipped_arrow", "Tipped Arrow"],
  ["fishing_rod", "Fishing Rod"],
  ["flint_and_steel", "Flint and Steel"],
  ["shears", "Shears"],
  ["diamond", "Diamond"],
  ["diamond_block", "Block of Diamond"],
  ["netherite_block", "Block of Netherite"],
  ["emerald", "Emerald"],
  ["emerald_block", "Block of Emerald"],
  ["gold_ingot", "Gold Ingot"],
  ["gold_block", "Block of Gold"],
  ["iron_ingot", "Iron Ingot"],
  ["iron_block", "Block of Iron"],
  ["coal", "Coal"],
  ["redstone", "Redstone Dust"],
  ["lapis_lazuli", "Lapis Lazuli"],
  ["quartz", "Nether Quartz"],
  ["amethyst_shard", "Amethyst Shard"],
  ["experience_bottle", "Bottle o' Enchanting"],
  ["enchanted_book", "Enchanted Book"],
  ["book", "Book"],
  ["name_tag", "Name Tag"],
  ["lead", "Lead"],
  ["saddle", "Saddle"],
  ["shulker_box", "Shulker Box"],
  ["chest", "Chest"],
  ["barrel", "Barrel"],
  ["cobweb", "Cobweb"],
  ["potion", "Potion"],
  ["splash_potion", "Splash Potion"],
  ["lingering_potion", "Lingering Potion"],
  ["glass_bottle", "Glass Bottle"],
  ["blaze_rod", "Blaze Rod"],
  ["blaze_powder", "Blaze Powder"],
  ["brewing_stand", "Brewing Stand"],
  ["nether_wart", "Nether Wart"],
  ["ghast_tear", "Ghast Tear"],
  ["fire_charge", "Fire Charge"],
  ["tnt", "TNT"],
  ["water_bucket", "Water Bucket"],
  ["lava_bucket", "Lava Bucket"],
  ["bucket", "Bucket"],
  ["cooked_beef", "Steak"],
  ["cooked_porkchop", "Cooked Porkchop"],
  ["cooked_chicken", "Cooked Chicken"],
  ["cooked_mutton", "Cooked Mutton"],
  ["cooked_salmon", "Cooked Salmon"],
  ["cooked_cod", "Cooked Cod"],
  ["bread", "Bread"],
  ["carrot", "Carrot"],
  ["golden_carrot", "Golden Carrot"],
  ["potato", "Potato"],
  ["baked_potato", "Baked Potato"],
  ["cake", "Cake"],
  ["pumpkin_pie", "Pumpkin Pie"],
  ["cookie", "Cookie"],
  ["sweet_berries", "Sweet Berries"],
  ["torch", "Torch"],
  ["stone", "Stone"],
  ["cobblestone", "Cobblestone"],
  ["deepslate", "Deepslate"],
  ["dirt", "Dirt"],
  ["grass_block", "Grass Block"],
  ["sand", "Sand"],
  ["gravel", "Gravel"],
  ["glass", "Glass"],
  ["oak_planks", "Oak Planks"],
  ["oak_log", "Oak Log"],
  ["spruce_planks", "Spruce Planks"],
  ["stick", "Stick"],
  ["stone_bricks", "Stone Bricks"],
  ["bricks", "Bricks"],
  ["netherrack", "Netherrack"],
  ["end_stone", "End Stone"],
  ["white_wool", "White Wool"],
  ["slime_block", "Slime Block"],
  ["honey_block", "Honey Block"],
  ["piston", "Piston"],
  ["sticky_piston", "Sticky Piston"],
  ["observer", "Observer"],
  ["hopper", "Hopper"],
  ["dispenser", "Dispenser"],
  ["repeater", "Redstone Repeater"],
  ["lever", "Lever"],
  ["crafting_table", "Crafting Table"],
  ["furnace", "Furnace"],
  ["anvil", "Anvil"],
  ["enchanting_table", "Enchanting Table"],
  ["beacon", "Beacon"],
  ["conduit", "Conduit"],
  ["heart_of_the_sea", "Heart of the Sea"],
  ["nether_star", "Nether Star"],
  ["dragon_egg", "Dragon Egg"],
  ["dragon_head", "Dragon Head"],
  ["command_block", "Command Block"],
  ["spyglass", "Spyglass"],
  ["compass", "Compass"],
  ["clock", "Clock"],
  ["map", "Empty Map"],
  ["snowball", "Snowball"],
  ["egg", "Egg"],
  ["ender_dragon_spawn_egg", "Spawn Egg (Ender Dragon)"],
  ["music_disc_pigstep", "Music Disc (Pigstep)"],
];

export type CatalogItem = { id: string; name: string };
export const ITEM_CATALOG: CatalogItem[] = C.map(([id, name]) => ({ id: `minecraft:${id}`, name }));
const CATALOG_NAMES = new Map(ITEM_CATALOG.map((i) => [i.id, i.name]));

/** Normalizes "diamond_sword" → "minecraft:diamond_sword"; lowercases. */
export function normalizeItemId(id: string): string {
  const v = id.trim().toLowerCase();
  return v.includes(":") ? v : `minecraft:${v}`;
}

const ITEM_ID_RE = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
/** Accepts `minecraft:xxx` and any `namespace:xxx` (custom/modded items). */
export function isValidItemId(id: string): boolean {
  if (typeof id !== "string" || id.length > 128 || id.includes("..")) return false;
  return ITEM_ID_RE.test(id.trim().toLowerCase().includes(":") ? id.trim().toLowerCase() : `minecraft:${id.trim().toLowerCase()}`);
}

function prettify(path: string): string {
  return path
    .split("/")
    .pop()!
    .split("_")
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

export function itemDisplayName(id: string): string {
  return CATALOG_NAMES.get(id) ?? prettify(id.includes(":") ? id.split(":")[1] : id);
}

const UNSTACKABLE_RE = /(_sword|_axe|_pickaxe|_shovel|_hoe|_helmet|_chestplate|_leggings|_boots|_horse_armor|_shulker_box)$/;
const UNSTACKABLE = new Set([
  "bow", "crossbow", "trident", "shield", "elytra", "mace", "totem_of_undying", "fishing_rod", "flint_and_steel", "shears", "potion",
  "splash_potion", "lingering_potion", "enchanted_book", "saddle", "water_bucket", "lava_bucket", "cake", "shulker_box", "brush",
  "carrot_on_a_stick", "warped_fungus_on_a_stick",
]);
const STACK16 = new Set(["ender_pearl", "snowball", "egg", "bucket", "honey_bottle", "armor_stand"]);

/** Max stack size for known items (modded ids default to 64). */
export function maxStackSize(id: string): number {
  const ns = id.includes(":") ? id.split(":")[0] : "minecraft";
  if (ns !== "minecraft") return 64;
  const p = id.split(":")[1] ?? id;
  if (UNSTACKABLE.has(p) || UNSTACKABLE_RE.test(p)) return 1;
  if (p.startsWith("music_disc_")) return 1;
  if (STACK16.has(p)) return 16;
  return 64;
}

/** Plain JSON-safe view of an item (no NBT tree) — what the UI receives. */
export type InvItem = { slot: number; id: string; count: number; damage?: number; enchantments: Enchantment[]; displayName?: string };
export type InventoryDto = { inventory: InvItem[]; ender: InvItem[] };

export type SlotRef = { section: Section; slot: number };
export type InvOp =
  | { kind: "set"; section: Section; slot: number; id: string; count: number }
  | { kind: "clear"; section: Section; slot: number }
  | { kind: "move"; from: SlotRef; to: SlotRef }
  | { kind: "clearSection"; section: Section };

/** Client-side mirror of applyOp on the DTO (for optimistic updates). */
export function applyOpToDto(dto: InventoryDto, op: InvOp): InventoryDto {
  const next: InventoryDto = { inventory: [...dto.inventory], ender: [...dto.ender] };
  const find = (s: Section, slot: number) => next[s].find((i) => i.slot === slot);
  const drop = (s: Section, slot: number) => {
    next[s] = next[s].filter((i) => i.slot !== slot);
  };
  switch (op.kind) {
    case "set": {
      const id = normalizeItemId(op.id);
      const existing = find(op.section, op.slot);
      drop(op.section, op.slot);
      next[op.section].push(existing && existing.id === id ? { ...existing, count: op.count } : { slot: op.slot, id, count: op.count, enchantments: [] });
      break;
    }
    case "clear":
      drop(op.section, op.slot);
      break;
    case "clearSection":
      next[op.section] = [];
      break;
    case "move": {
      const a = find(op.from.section, op.from.slot);
      if (!a) break;
      const b = find(op.to.section, op.to.slot);
      drop(op.from.section, op.from.slot);
      drop(op.to.section, op.to.slot);
      next[op.to.section].push({ ...a, slot: op.to.slot });
      if (b) next[op.from.section].push({ ...b, slot: op.from.slot });
      break;
    }
  }
  next.inventory.sort((x, y) => x.slot - y.slot);
  next.ender.sort((x, y) => x.slot - y.slot);
  return next;
}
