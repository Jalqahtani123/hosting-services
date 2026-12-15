/**
 * Pure NBT (Java edition, big-endian) reader/writer for tag types 0–12.
 * Every value keeps its original tag type, so an unmodified read → write round trip is byte-identical
 * (for uncompressed data; gzip output depends on the compressor, but its content is identical).
 */
import zlib from "node:zlib";

export const TAG = {
  End: 0,
  Byte: 1,
  Short: 2,
  Int: 3,
  Long: 4,
  Float: 5,
  Double: 6,
  ByteArray: 7,
  String: 8,
  List: 9,
  Compound: 10,
  IntArray: 11,
  LongArray: 12,
} as const;

export type TagId = (typeof TAG)[keyof typeof TAG];

export type ByteTag = { type: "byte"; value: number };
export type ShortTag = { type: "short"; value: number };
export type IntTag = { type: "int"; value: number };
export type LongTag = { type: "long"; value: bigint };
export type FloatTag = { type: "float"; value: number };
export type DoubleTag = { type: "double"; value: number };
export type ByteArrayTag = { type: "byteArray"; value: number[] };
export type StringTag = { type: "string"; value: string };
/** `elementType` is the numeric id written in the list header (kept even for empty lists). */
export type ListTag = { type: "list"; elementType: number; value: Tag[] };
export type CompoundTag = { type: "compound"; value: Map<string, Tag> };
export type IntArrayTag = { type: "intArray"; value: number[] };
export type LongArrayTag = { type: "longArray"; value: bigint[] };

export type Tag =
  | ByteTag
  | ShortTag
  | IntTag
  | LongTag
  | FloatTag
  | DoubleTag
  | ByteArrayTag
  | StringTag
  | ListTag
  | CompoundTag
  | IntArrayTag
  | LongArrayTag;

export type NbtRoot = { name: string; value: CompoundTag };

const TYPE_NAMES: Record<number, Tag["type"]> = {
  1: "byte",
  2: "short",
  3: "int",
  4: "long",
  5: "float",
  6: "double",
  7: "byteArray",
  8: "string",
  9: "list",
  10: "compound",
  11: "intArray",
  12: "longArray",
};

const TYPE_IDS: Record<Tag["type"], number> = {
  byte: 1,
  short: 2,
  int: 3,
  long: 4,
  float: 5,
  double: 6,
  byteArray: 7,
  string: 8,
  list: 9,
  compound: 10,
  intArray: 11,
  longArray: 12,
};

export function tagId(tag: Tag): number {
  return TYPE_IDS[tag.type];
}

/* ───────────── builders ───────────── */

export const nbt = {
  byte: (value: number): ByteTag => ({ type: "byte", value }),
  short: (value: number): ShortTag => ({ type: "short", value }),
  int: (value: number): IntTag => ({ type: "int", value }),
  long: (value: bigint | number): LongTag => ({ type: "long", value: BigInt(value) }),
  float: (value: number): FloatTag => ({ type: "float", value }),
  double: (value: number): DoubleTag => ({ type: "double", value }),
  string: (value: string): StringTag => ({ type: "string", value }),
  byteArray: (value: number[]): ByteArrayTag => ({ type: "byteArray", value }),
  intArray: (value: number[]): IntArrayTag => ({ type: "intArray", value }),
  longArray: (value: bigint[]): LongArrayTag => ({ type: "longArray", value }),
  list: (items: Tag[], elementType?: number): ListTag => ({
    type: "list",
    elementType: elementType ?? (items.length ? tagId(items[0]) : TAG.End),
    value: items,
  }),
  compound: (entries: Record<string, Tag> | Map<string, Tag> = {}): CompoundTag => ({
    type: "compound",
    value: entries instanceof Map ? entries : new Map(Object.entries(entries)),
  }),
};

/* ───────────── reader ───────────── */

class Reader {
  pos = 0;
  constructor(private buf: Buffer) {}

  private need(n: number) {
    if (n < 0 || this.pos + n > this.buf.length) throw new Error("Corrupt NBT data (unexpected end of file)");
  }
  u8() {
    this.need(1);
    return this.buf[this.pos++];
  }
  i8() {
    this.need(1);
    return this.buf.readInt8(this.pos++);
  }
  i16() {
    this.need(2);
    const v = this.buf.readInt16BE(this.pos);
    this.pos += 2;
    return v;
  }
  u16() {
    this.need(2);
    const v = this.buf.readUInt16BE(this.pos);
    this.pos += 2;
    return v;
  }
  i32() {
    this.need(4);
    const v = this.buf.readInt32BE(this.pos);
    this.pos += 4;
    return v;
  }
  i64() {
    this.need(8);
    const v = this.buf.readBigInt64BE(this.pos);
    this.pos += 8;
    return v;
  }
  f32() {
    this.need(4);
    const v = this.buf.readFloatBE(this.pos);
    this.pos += 4;
    return v;
  }
  f64() {
    this.need(8);
    const v = this.buf.readDoubleBE(this.pos);
    this.pos += 8;
    return v;
  }
  str() {
    const len = this.u16();
    this.need(len);
    const s = this.buf.toString("utf8", this.pos, this.pos + len);
    this.pos += len;
    return s;
  }
  get done() {
    return this.pos >= this.buf.length;
  }
}

function readPayload(r: Reader, id: number, depth: number): Tag {
  if (depth > 512) throw new Error("NBT is nested too deeply");
  switch (id) {
    case 1:
      return { type: "byte", value: r.i8() };
    case 2:
      return { type: "short", value: r.i16() };
    case 3:
      return { type: "int", value: r.i32() };
    case 4:
      return { type: "long", value: r.i64() };
    case 5:
      return { type: "float", value: r.f32() };
    case 6:
      return { type: "double", value: r.f64() };
    case 7: {
      const n = r.i32();
      const value: number[] = [];
      for (let i = 0; i < n; i++) value.push(r.i8());
      return { type: "byteArray", value };
    }
    case 8:
      return { type: "string", value: r.str() };
    case 9: {
      const elementType = r.u8();
      const n = r.i32();
      const value: Tag[] = [];
      if (n > 0 && !TYPE_NAMES[elementType]) throw new Error("Corrupt NBT data (bad list type)");
      for (let i = 0; i < n; i++) value.push(readPayload(r, elementType, depth + 1));
      return { type: "list", elementType, value };
    }
    case 10: {
      const value = new Map<string, Tag>();
      for (;;) {
        const t = r.u8();
        if (t === 0) break;
        if (!TYPE_NAMES[t]) throw new Error("Corrupt NBT data (unknown tag type)");
        const key = r.str();
        value.set(key, readPayload(r, t, depth + 1));
      }
      return { type: "compound", value };
    }
    case 11: {
      const n = r.i32();
      const value: number[] = [];
      for (let i = 0; i < n; i++) value.push(r.i32());
      return { type: "intArray", value };
    }
    case 12: {
      const n = r.i32();
      const value: bigint[] = [];
      for (let i = 0; i < n; i++) value.push(r.i64());
      return { type: "longArray", value };
    }
    default:
      throw new Error("Corrupt NBT data (unknown tag type)");
  }
}

export function isGzip(buf: Buffer): boolean {
  return buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
}

/** Reads a (possibly gzip-compressed) NBT file. Returns the named root compound. */
export function readNbt(input: Buffer): NbtRoot {
  const buf = isGzip(input) ? zlib.gunzipSync(input) : input;
  const r = new Reader(buf);
  const t = r.u8();
  if (t !== 10) throw new Error("Not a valid NBT file (root must be a compound)");
  const name = r.str();
  const value = readPayload(r, 10, 0) as CompoundTag;
  return { name, value };
}

/* ───────────── writer ───────────── */

class Writer {
  private chunks: Buffer[] = [];
  push(b: Buffer) {
    this.chunks.push(b);
  }
  u8(v: number) {
    this.push(Buffer.from([v & 0xff]));
  }
  i16(v: number) {
    const b = Buffer.alloc(2);
    b.writeInt16BE(v);
    this.push(b);
  }
  u16(v: number) {
    const b = Buffer.alloc(2);
    b.writeUInt16BE(v);
    this.push(b);
  }
  i32(v: number) {
    const b = Buffer.alloc(4);
    b.writeInt32BE(v);
    this.push(b);
  }
  i64(v: bigint) {
    const b = Buffer.alloc(8);
    b.writeBigInt64BE(BigInt.asIntN(64, v));
    this.push(b);
  }
  f32(v: number) {
    const b = Buffer.alloc(4);
    b.writeFloatBE(v);
    this.push(b);
  }
  f64(v: number) {
    const b = Buffer.alloc(8);
    b.writeDoubleBE(v);
    this.push(b);
  }
  str(s: string) {
    const data = Buffer.from(s, "utf8");
    if (data.length > 0xffff) throw new Error("NBT string too long");
    this.u16(data.length);
    this.push(data);
  }
  result() {
    return Buffer.concat(this.chunks);
  }
}

function writePayload(w: Writer, tag: Tag) {
  switch (tag.type) {
    case "byte":
      w.u8(tag.value);
      break;
    case "short":
      w.i16(tag.value);
      break;
    case "int":
      w.i32(tag.value);
      break;
    case "long":
      w.i64(tag.value);
      break;
    case "float":
      w.f32(tag.value);
      break;
    case "double":
      w.f64(tag.value);
      break;
    case "byteArray":
      w.i32(tag.value.length);
      w.push(Buffer.from(Int8Array.from(tag.value).buffer));
      break;
    case "string":
      w.str(tag.value);
      break;
    case "list": {
      const elementType = tag.value.length ? tagId(tag.value[0]) : tag.elementType;
      for (const item of tag.value) if (tagId(item) !== elementType) throw new Error("NBT list holds mixed tag types");
      w.u8(elementType);
      w.i32(tag.value.length);
      for (const item of tag.value) writePayload(w, item);
      break;
    }
    case "compound":
      for (const [key, child] of tag.value) {
        w.u8(tagId(child));
        w.str(key);
        writePayload(w, child);
      }
      w.u8(0);
      break;
    case "intArray":
      w.i32(tag.value.length);
      for (const v of tag.value) w.i32(v);
      break;
    case "longArray":
      w.i32(tag.value.length);
      for (const v of tag.value) w.i64(v);
      break;
  }
}

export function writeNbt(root: NbtRoot, opts: { gzip?: boolean } = {}): Buffer {
  const w = new Writer();
  w.u8(10);
  w.str(root.name);
  writePayload(w, root.value);
  const raw = w.result();
  return opts.gzip ? zlib.gzipSync(raw) : raw;
}

/* ───────────── small helpers ───────────── */

export function getCompound(c: CompoundTag, key: string): CompoundTag | undefined {
  const t = c.value.get(key);
  return t?.type === "compound" ? t : undefined;
}

export function getList(c: CompoundTag, key: string): ListTag | undefined {
  const t = c.value.get(key);
  return t?.type === "list" ? t : undefined;
}

export function getString(c: CompoundTag, key: string): string | undefined {
  const t = c.value.get(key);
  return t?.type === "string" ? t.value : undefined;
}

/** Any integer-like numeric tag as a JS number. */
export function getNumber(c: CompoundTag, key: string): number | undefined {
  const t = c.value.get(key);
  if (!t) return undefined;
  if (t.type === "byte" || t.type === "short" || t.type === "int" || t.type === "float" || t.type === "double") return t.value;
  if (t.type === "long") return Number(t.value);
  return undefined;
}
