/**
 * Pure helpers that read and edit a player's `Inventory` / `EnderItems` inside a parsed player .dat.
 * Supports the modern item format (1.20.5+: `count` int + `components`) and the legacy one
 * (`Count` byte + `Damage` + `tag`). Edits preserve every unknown field of the file and of untouched items.
 */
import {
  SLOT_OFFHAND,
  isValidSlot,
  isValidItemId,
  itemDisplayName,
  maxStackSize,
  normalizeItemId,
  type Enchantment,
  type InvItem,
  type InvOp,
  type InventoryDto,
  type Section,
} from "./inventory-shared";
import { nbt, getCompound, getList, getNumber, getString, type CompoundTag, type ListTag, type NbtRoot, type Tag } from "./nbt";

export * from "./inventory-shared";

export const SECTION_KEY: Record<Section, string> = { inventory: "Inventory", ender: "EnderItems" };

/** First DataVersion that uses the 1.20.5 item format (24w09a). */
export const MODERN_ITEM_DATA_VERSION = 3837;

export type ItemSlot = {
  slot: number;
  id: string;
  count: number;
  damage?: number;
  enchantments: Enchantment[];
  displayName?: string;
  /** The untouched item compound (all unknown fields live here). */
  raw: CompoundTag;
};
export type ItemStackInput = { id: string; count: number };

export function assertSlot(section: Section, slot: number) {
  if (!isValidSlot(section, slot)) throw new Error(`Invalid ${section === "ender" ? "ender chest" : "inventory"} slot ${slot}`);
}

/* ───────────── parsing ───────────── */

function textFromJson(raw: string): string | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  try {
    const j = JSON.parse(s) as unknown;
    return textFromComponent(j);
  } catch {
    return s;
  }
}

function textFromComponent(j: unknown): string | undefined {
  if (typeof j === "string") return j;
  if (Array.isArray(j)) return j.map((x) => textFromComponent(x) ?? "").join("") || undefined;
  if (j && typeof j === "object") {
    const o = j as { text?: unknown; extra?: unknown };
    const own = typeof o.text === "string" ? o.text : "";
    const extra = Array.isArray(o.extra) ? o.extra.map((x) => textFromComponent(x) ?? "").join("") : "";
    return own + extra || undefined;
  }
  return undefined;
}

/** Text components in NBT form (1.21.5+: string or compound with `text`). */
function textFromTag(t: Tag | undefined): string | undefined {
  if (!t) return undefined;
  if (t.type === "string") return textFromJson(t.value);
  if (t.type === "compound") {
    const text = getString(t, "text") ?? "";
    const extra = getList(t, "extra");
    const more = extra ? extra.value.map((x) => textFromTag(x) ?? "").join("") : "";
    return text + more || undefined;
  }
  return undefined;
}

function readEnchantmentCompound(c: CompoundTag | undefined): Enchantment[] {
  if (!c) return [];
  const levels = getCompound(c, "levels") ?? c;
  const out: Enchantment[] = [];
  for (const [id, t] of levels.value) {
    if (id === "show_in_tooltip") continue;
    if (t.type === "int" || t.type === "short" || t.type === "byte") out.push({ id, level: t.value });
  }
  return out;
}

function readLegacyEnchantments(list: ListTag | undefined): Enchantment[] {
  if (!list) return [];
  const out: Enchantment[] = [];
  for (const e of list.value) {
    if (e.type !== "compound") continue;
    const id = getString(e, "id");
    const lvl = getNumber(e, "lvl");
    if (id && lvl !== undefined) out.push({ id, level: lvl });
  }
  return out;
}

export function parseItem(item: CompoundTag): ItemSlot | null {
  const id = getString(item, "id");
  const slot = getNumber(item, "Slot");
  if (!id || slot === undefined) return null;
  const modern = item.value.has("count") || (item.value.has("components") && !item.value.has("Count"));
  const count = modern ? (getNumber(item, "count") ?? 1) : (getNumber(item, "Count") ?? 1);
  let damage: number | undefined;
  let displayName: string | undefined;
  let enchantments: Enchantment[] = [];
  const components = getCompound(item, "components");
  if (components) {
    const dmg = getNumber(components, "minecraft:damage");
    if (dmg !== undefined) damage = dmg;
    displayName = textFromTag(components.value.get("minecraft:custom_name"));
    enchantments = [
      ...readEnchantmentCompound(getCompound(components, "minecraft:enchantments")),
      ...readEnchantmentCompound(getCompound(components, "minecraft:stored_enchantments")),
    ];
  }
  const tag = getCompound(item, "tag");
  if (tag) {
    damage ??= getNumber(tag, "Damage");
    const display = getCompound(tag, "display");
    if (display) displayName ??= textFromTag(display.value.get("Name"));
    enchantments = [
      ...enchantments,
      ...readLegacyEnchantments(getList(tag, "Enchantments")),
      ...readLegacyEnchantments(getList(tag, "StoredEnchantments")),
    ];
  }
  damage ??= getNumber(item, "Damage");
  if (damage === 0) damage = undefined;
  const out: ItemSlot = { slot, id, count, enchantments, raw: item };
  if (damage !== undefined) out.damage = damage;
  if (displayName) out.displayName = displayName;
  return out;
}

export function getItemList(root: NbtRoot, section: Section): ListTag | undefined {
  return getList(root.value, SECTION_KEY[section]);
}

/** All items of a section (sorted by slot; entries without id/Slot are ignored but never dropped on write). */
export function parseSection(root: NbtRoot, section: Section): ItemSlot[] {
  const list = getItemList(root, section);
  if (!list) return [];
  const items: ItemSlot[] = [];
  for (const t of list.value) {
    if (t.type !== "compound") continue;
    const parsed = parseItem(t);
    if (parsed && isValidSlot(section, parsed.slot)) items.push(parsed);
  }
  return items.sort((a, b) => a.slot - b.slot);
}

export function getDataVersion(root: NbtRoot): number | undefined {
  return getNumber(root.value, "DataVersion");
}

/* ───────────── editing (mutates `root` in place) ───────────── */

function ensureList(root: NbtRoot, section: Section): ListTag {
  const key = SECTION_KEY[section];
  const existing = root.value.value.get(key);
  if (existing?.type === "list") return existing;
  const list = nbt.list([], 10);
  root.value.value.set(key, list);
  return list;
}

function findIndex(list: ListTag, slot: number): number {
  return list.value.findIndex((t) => t.type === "compound" && getNumber(t, "Slot") === slot && t.value.has("id"));
}

/** Which item format the file already uses; falls back to DataVersion for empty inventories. */
export function detectFormat(root: NbtRoot): "modern" | "legacy" {
  for (const section of ["inventory", "ender"] as Section[]) {
    const list = getItemList(root, section);
    for (const t of list?.value ?? []) {
      if (t.type !== "compound") continue;
      if (t.value.has("count")) return "modern";
      if (t.value.has("Count")) return "legacy";
    }
  }
  const dv = getDataVersion(root);
  return dv !== undefined && dv < MODERN_ITEM_DATA_VERSION ? "legacy" : "modern";
}

function buildItem(format: "modern" | "legacy", slot: number, stack: ItemStackInput): CompoundTag {
  const c = nbt.compound();
  c.value.set("Slot", nbt.byte(slot));
  c.value.set("id", nbt.string(normalizeItemId(stack.id)));
  if (format === "modern") c.value.set("count", nbt.int(stack.count));
  else c.value.set("Count", nbt.byte(stack.count));
  return c;
}

function setCount(item: CompoundTag, count: number) {
  if (item.value.has("count") || (!item.value.has("Count") && item.value.has("components"))) item.value.set("count", nbt.int(count));
  else item.value.set("Count", nbt.byte(count));
}

/** Replaces (or fills) a slot. Same item id → only the count changes, keeping enchantments and other data. */
export function setSlot(root: NbtRoot, section: Section, slot: number, stack: ItemStackInput): void {
  assertSlot(section, slot);
  const id = normalizeItemId(stack.id);
  if (!isValidItemId(id)) throw new Error("Invalid item id");
  if (!Number.isInteger(stack.count) || stack.count < 1 || stack.count > 127) throw new Error("Invalid item count");
  const format = detectFormat(root);
  const list = ensureList(root, section);
  const idx = findIndex(list, slot);
  if (idx >= 0) {
    const existing = list.value[idx] as CompoundTag;
    if (getString(existing, "id") === id) {
      setCount(existing, stack.count);
      return;
    }
    list.value[idx] = buildItem(format, slot, { id, count: stack.count });
    return;
  }
  list.value.push(buildItem(format, slot, { id, count: stack.count }));
  list.elementType = 10;
}

export function clearSlot(root: NbtRoot, section: Section, slot: number): void {
  assertSlot(section, slot);
  const list = getItemList(root, section);
  if (!list) return;
  list.value = list.value.filter((t) => !(t.type === "compound" && getNumber(t, "Slot") === slot));
}

export function clearSection(root: NbtRoot, section: Section): void {
  const list = getItemList(root, section);
  if (list) list.value = [];
}

/** Moves a stack; swaps with the destination when occupied. Works across inventory ↔ ender chest. */
export function moveSlot(root: NbtRoot, from: { section: Section; slot: number }, to: { section: Section; slot: number }): void {
  assertSlot(from.section, from.slot);
  assertSlot(to.section, to.slot);
  if (from.section === to.section && from.slot === to.slot) return;
  const fromList = getItemList(root, from.section);
  const fi = fromList ? findIndex(fromList, from.slot) : -1;
  if (!fromList || fi < 0) throw new Error("That slot is empty");
  const toList = ensureList(root, to.section);
  const ti = findIndex(toList, to.slot);
  const moving = fromList.value[fi] as CompoundTag;
  const displaced = ti >= 0 ? (toList.value[ti] as CompoundTag) : undefined;
  moving.value.set("Slot", nbt.byte(to.slot));
  displaced?.value.set("Slot", nbt.byte(from.slot));
  if (fromList === toList) {
    // same list: slots were rewritten in place, nothing to relocate
    return;
  }
  fromList.value.splice(fi, 1);
  if (displaced) {
    toList.value[ti] = moving;
    fromList.value.push(displaced);
    fromList.elementType = 10;
  } else {
    toList.value.push(moving);
    toList.elementType = 10;
  }
}

/* ───────────── client-safe DTO + operations ───────────── */

export function toDto(item: ItemSlot): InvItem {
  const { raw: _raw, ...rest } = item;
  void _raw;
  return rest;
}

export function inventoryDto(root: NbtRoot): InventoryDto {
  return { inventory: parseSection(root, "inventory").map(toDto), ender: parseSection(root, "ender").map(toDto) };
}

export function applyOp(root: NbtRoot, op: InvOp): void {
  switch (op.kind) {
    case "set": {
      const id = normalizeItemId(op.id);
      if (!isValidItemId(id)) throw new Error("That item id isn't valid");
      const max = maxStackSize(id);
      if (!Number.isInteger(op.count) || op.count < 1 || op.count > max) throw new Error(`Quantity must be 1–${max} for ${itemDisplayName(id)}`);
      setSlot(root, op.section, op.slot, { id, count: op.count });
      return;
    }
    case "clear":
      return clearSlot(root, op.section, op.slot);
    case "move":
      return moveSlot(root, op.from, op.to);
    case "clearSection":
      return clearSection(root, op.section);
  }
}

