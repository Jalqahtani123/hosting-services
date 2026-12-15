/** Pure Minecraft Server List Ping (SLP) packet helpers — no I/O, unit-tested. */

export const SLP_PROTOCOL = 767;

export function encodeVarInt(value: number): Buffer {
  let v = value >>> 0;
  const out: number[] = [];
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return Buffer.from(out);
}

/** Returns the decoded VarInt and how many bytes it used, or null when the buffer ends mid-number. */
export function readVarInt(buf: Buffer, offset = 0): { value: number; size: number } | null {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    if (offset + i >= buf.length) return null;
    const b = buf[offset + i];
    value |= (b & 0x7f) << (7 * i);
    if ((b & 0x80) === 0) return { value: value | 0, size: i + 1 };
  }
  throw new Error("VarInt too long");
}

export function encodeString(s: string): Buffer {
  const body = Buffer.from(s, "utf8");
  return Buffer.concat([encodeVarInt(body.length), body]);
}

/** Wraps a packet body (id + payload) in its length prefix. */
export function framePacket(body: Buffer): Buffer {
  return Buffer.concat([encodeVarInt(body.length), body]);
}

export function buildHandshake(host: string, port: number, protocol = SLP_PROTOCOL): Buffer {
  const portBuf = Buffer.alloc(2);
  portBuf.writeUInt16BE(port & 0xffff, 0);
  return framePacket(Buffer.concat([encodeVarInt(0x00), encodeVarInt(protocol), encodeString(host), portBuf, encodeVarInt(1)]));
}

export function buildStatusRequest(): Buffer {
  return framePacket(encodeVarInt(0x00));
}

/** Extracts the status JSON string from a (possibly partial) response stream; null while incomplete. */
export function tryParseStatusFrame(buf: Buffer): string | null {
  const len = readVarInt(buf, 0);
  if (!len) return null;
  if (buf.length < len.size + len.value) return null;
  const body = buf.subarray(len.size, len.size + len.value);
  const id = readVarInt(body, 0);
  if (!id || id.value !== 0x00) throw new Error("Unexpected status packet");
  const strLen = readVarInt(body, id.size);
  if (!strLen) throw new Error("Malformed status packet");
  const start = id.size + strLen.size;
  if (body.length < start + strLen.value) throw new Error("Truncated status string");
  return body.subarray(start, start + strLen.value).toString("utf8");
}

export type SlpStatus = { online: number; max: number; version: string; description: string };

function flattenChat(d: unknown): string {
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map(flattenChat).join("");
  if (d && typeof d === "object") {
    const o = d as { text?: unknown; extra?: unknown };
    return `${typeof o.text === "string" ? o.text : ""}${o.extra ? flattenChat(o.extra) : ""}`;
  }
  return "";
}

export function parseStatusJson(json: string): SlpStatus {
  const o = JSON.parse(json) as { players?: { online?: unknown; max?: unknown }; version?: { name?: unknown }; description?: unknown };
  const online = Number(o.players?.online);
  const max = Number(o.players?.max);
  return {
    online: Number.isFinite(online) && online >= 0 ? Math.floor(online) : 0,
    max: Number.isFinite(max) && max >= 0 ? Math.floor(max) : 0,
    version: typeof o.version?.name === "string" ? o.version.name : "",
    description: flattenChat(o.description).replace(/§./g, "").trim(),
  };
}
