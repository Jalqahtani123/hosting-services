import { describe, expect, it } from "vitest";
import zlib from "node:zlib";
import { nbt, readNbt, writeNbt, type NbtRoot } from "@/lib/nbt";
import {
  ITEM_CATALOG,
  clearSection,
  clearSlot,
  isValidItemId,
  maxStackSize,
  moveSlot,
  parseSection,
  setSlot,
} from "@/lib/nbt-inventory";
import { buildPlayerRoot } from "../e2e/make-playerdata";

const fresh = (): NbtRoot => readNbt(writeNbt(buildPlayerRoot()));

describe("nbt round trip", () => {
  it("is byte-identical for an unmodified player file", () => {
    const bytes = writeNbt(buildPlayerRoot());
    expect(writeNbt(readNbt(bytes)).equals(bytes)).toBe(true);
  });

  it("covers every tag type including bigint longs and empty lists", () => {
    const root: NbtRoot = {
      name: "root",
      value: nbt.compound({
        b: nbt.byte(-5),
        s: nbt.short(-300),
        i: nbt.int(123456),
        l: nbt.long(-9007199254740993n),
        f: nbt.float(1.5),
        d: nbt.double(-2.25),
        ba: nbt.byteArray([1, -2, 3]),
        str: nbt.string("héllo ✓"),
        li: nbt.list([nbt.int(1), nbt.int(2)]),
        empty: nbt.list([], 8),
        emptyEnd: nbt.list([]),
        c: nbt.compound({ x: nbt.byte(1) }),
        ia: nbt.intArray([1, -1]),
        la: nbt.longArray([1n, -1n, 1n << 60n]),
      }),
    };
    const bytes = writeNbt(root);
    const back = readNbt(bytes);
    expect(back.name).toBe("root");
    expect(back.value.value.get("l")).toEqual({ type: "long", value: -9007199254740993n });
    expect(back.value.value.get("b")).toEqual({ type: "byte", value: -5 });
    expect(writeNbt(back).equals(bytes)).toBe(true);
  });

  it("detects gzip automatically", () => {
    const root = buildPlayerRoot();
    const gz = writeNbt(root, { gzip: true });
    expect(gz[0]).toBe(0x1f);
    expect(gz[1]).toBe(0x8b);
    expect(writeNbt(readNbt(gz)).equals(writeNbt(root))).toBe(true);
    expect(readNbt(zlib.gzipSync(writeNbt(root))).value.value.has("Inventory")).toBe(true);
  });

  it("rejects garbage", () => {
    expect(() => readNbt(Buffer.from([1, 2, 3]))).toThrow();
  });
});

describe("inventory model", () => {
  it("maps slots and parses modern items", () => {
    const root = fresh();
    const inv = parseSection(root, "inventory");
    expect(inv.map((i) => i.slot)).toEqual([-106, 0, 1, 2, 3, 4, 5, 6, 9, 10, 100, 101, 102, 103]);
    const sword = inv.find((i) => i.slot === 0)!;
    expect(sword.id).toBe("minecraft:netherite_sword");
    expect(sword.count).toBe(1);
    expect(sword.damage).toBe(12);
    expect(sword.enchantments).toContainEqual({ id: "minecraft:sharpness", level: 5 });
    expect(inv.find((i) => i.slot === 103)!.displayName).toBe("Crown");
    expect(inv.find((i) => i.slot === -106)!.id).toBe("minecraft:shield");
    expect(parseSection(root, "ender").map((i) => i.slot)).toEqual([0, 1, 13]);
  });

  it("parses legacy items", () => {
    const root: NbtRoot = {
      name: "",
      value: nbt.compound({
        DataVersion: nbt.int(3700),
        Inventory: nbt.list([
          nbt.compound({
            Slot: nbt.byte(0),
            id: nbt.string("minecraft:diamond_sword"),
            Count: nbt.byte(1),
            tag: nbt.compound({
              Damage: nbt.int(7),
              Enchantments: nbt.list([nbt.compound({ id: nbt.string("minecraft:sharpness"), lvl: nbt.short(4) })]),
              display: nbt.compound({ Name: nbt.string('{"text":"Excalibur"}') }),
            }),
          }),
        ]),
      }),
    };
    const [it] = parseSection(root, "inventory");
    expect(it).toMatchObject({ slot: 0, id: "minecraft:diamond_sword", count: 1, damage: 7, displayName: "Excalibur" });
    expect(it.enchantments).toEqual([{ id: "minecraft:sharpness", level: 4 }]);
  });

  it("writes the format already in the file", () => {
    const legacy: NbtRoot = {
      name: "",
      value: nbt.compound({
        DataVersion: nbt.int(3700),
        Inventory: nbt.list([nbt.compound({ Slot: nbt.byte(0), id: nbt.string("minecraft:stone"), Count: nbt.byte(2) })]),
      }),
    };
    setSlot(legacy, "inventory", 1, { id: "minecraft:dirt", count: 5 });
    const added = parseSection(readNbt(writeNbt(legacy)), "inventory").find((i) => i.slot === 1)!;
    expect(added.raw.value.has("Count")).toBe(true);
    expect(added.raw.value.has("count")).toBe(false);

    const modern = fresh();
    setSlot(modern, "inventory", 20, { id: "minecraft:mace", count: 1 });
    const m = parseSection(modern, "inventory").find((i) => i.slot === 20)!;
    expect(m.raw.value.get("count")).toEqual({ type: "int", value: 1 });
  });

  it("uses DataVersion for empty inventories", () => {
    const mk = (dv: number): NbtRoot => ({ name: "", value: nbt.compound({ DataVersion: nbt.int(dv) }) });
    const old = mk(3700);
    setSlot(old, "inventory", 0, { id: "stone", count: 1 });
    expect(parseSection(old, "inventory")[0].raw.value.has("Count")).toBe(true);
    expect(parseSection(old, "inventory")[0].id).toBe("minecraft:stone");
    const neu = mk(3837);
    setSlot(neu, "ender", 0, { id: "minecraft:stone", count: 1 });
    expect(parseSection(neu, "ender")[0].raw.value.has("count")).toBe(true);
  });

  it("preserves unknown fields on edit", () => {
    const root = fresh();
    setSlot(root, "inventory", 20, { id: "minecraft:mace", count: 1 });
    clearSlot(root, "inventory", 2);
    const out = readNbt(writeNbt(root));
    for (const k of ["Health", "XpLevel", "Dimension", "Pos", "UUID", "SelectedItemSlot"]) {
      expect(out.value.value.get(k)).toEqual(buildPlayerRoot().value.value.get(k));
    }
    const sword = parseSection(out, "inventory").find((i) => i.slot === 0)!;
    expect(sword.enchantments).toHaveLength(2);
    expect(sword.damage).toBe(12);
    expect(parseSection(out, "inventory").some((i) => i.slot === 2)).toBe(false);
  });

  it("keeps enchantments when only the count changes, drops them when the item changes", () => {
    const root = fresh();
    setSlot(root, "inventory", 0, { id: "minecraft:netherite_sword", count: 1 });
    expect(parseSection(root, "inventory").find((i) => i.slot === 0)!.enchantments).toHaveLength(2);
    setSlot(root, "inventory", 0, { id: "minecraft:mace", count: 1 });
    const s = parseSection(root, "inventory").find((i) => i.slot === 0)!;
    expect(s.id).toBe("minecraft:mace");
    expect(s.enchantments).toHaveLength(0);
  });

  it("moves and swaps slots, including between inventory and ender chest", () => {
    const root = fresh();
    moveSlot(root, { section: "inventory", slot: 0 }, { section: "inventory", slot: 30 });
    expect(parseSection(root, "inventory").find((i) => i.slot === 30)!.id).toBe("minecraft:netherite_sword");
    expect(parseSection(root, "inventory").some((i) => i.slot === 0)).toBe(false);

    moveSlot(root, { section: "inventory", slot: 30 }, { section: "ender", slot: 0 }); // swap with diamond block
    expect(parseSection(root, "ender").find((i) => i.slot === 0)!.id).toBe("minecraft:netherite_sword");
    expect(parseSection(root, "inventory").find((i) => i.slot === 30)!.id).toBe("minecraft:diamond_block");

    moveSlot(root, { section: "inventory", slot: 1 }, { section: "inventory", slot: 3 }); // swap within list
    const inv = parseSection(root, "inventory");
    expect(inv.find((i) => i.slot === 1)!.id).toBe("minecraft:enchanted_golden_apple");
    expect(inv.find((i) => i.slot === 3)!.id).toBe("minecraft:totem_of_undying");
    expect(() => moveSlot(root, { section: "inventory", slot: 35 }, { section: "inventory", slot: 1 })).toThrow(/empty/);
    expect(() => moveSlot(root, { section: "inventory", slot: 99 }, { section: "inventory", slot: 1 })).toThrow(/Invalid/);
  });

  it("clears sections", () => {
    const root = fresh();
    clearSection(root, "ender");
    expect(parseSection(readNbt(writeNbt(root)), "ender")).toEqual([]);
    clearSection(root, "inventory");
    expect(parseSection(root, "inventory")).toEqual([]);
  });
});

describe("catalog", () => {
  it("has ~120 items and validates ids", () => {
    expect(ITEM_CATALOG.length).toBeGreaterThanOrEqual(120);
    expect(new Set(ITEM_CATALOG.map((i) => i.id)).size).toBe(ITEM_CATALOG.length);
    for (const id of ["minecraft:mace", "minecraft:wind_charge", "minecraft:enchanted_golden_apple", "minecraft:respawn_anchor"]) {
      expect(ITEM_CATALOG.some((i) => i.id === id)).toBe(true);
    }
    expect(isValidItemId("minecraft:diamond")).toBe(true);
    expect(isValidItemId("mymod:ruby_sword")).toBe(true);
    expect(isValidItemId("diamond")).toBe(true);
    expect(isValidItemId("bad id")).toBe(false);
    expect(isValidItemId("a:b:c")).toBe(false);
    expect(isValidItemId("../etc")).toBe(false);
    expect(maxStackSize("minecraft:netherite_sword")).toBe(1);
    expect(maxStackSize("minecraft:ender_pearl")).toBe(16);
    expect(maxStackSize("minecraft:obsidian")).toBe(64);
    expect(maxStackSize("mymod:thing")).toBe(64);
  });
});
