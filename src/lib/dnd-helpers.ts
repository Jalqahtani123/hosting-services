/** Pure helpers behind the drag-and-drop upgrades (no Node or DOM imports, so client and server share them). */

/** Moves the item at `from` to `to`. Out-of-range or identical indexes return a copy unchanged. */
export function reorder<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (from === to || from < 0 || to < 0 || from >= next.length || to >= next.length) return next;
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** Moves `item` one step (delta -1 = up/left, +1 = down/right). Unknown items and the ends leave the list as is. */
export function moveByOffset<T>(items: readonly T[], item: T, delta: -1 | 1): T[] {
  const i = items.indexOf(item);
  return i < 0 ? [...items] : reorder(items, i, i + delta);
}

/** Largest source we try to draw: stops a decompression-bomb image from exhausting browser memory. */
export const MAX_ICON_SOURCE_PIXELS = 64_000_000;

export type ContainFit = { dx: number; dy: number; dw: number; dh: number };

/** Where to draw a `w`x`h` image on a square `size` canvas so all of it is visible and centred (letterboxed, never stretched). */
export function containFit(w: number, h: number, size = 64): ContainFit | null {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0 || w * h > MAX_ICON_SOURCE_PIXELS) return null;
  const scale = Math.min(size / w, size / h);
  const dw = Math.max(1, Math.round(w * scale));
  const dh = Math.max(1, Math.round(h * scale));
  return { dx: Math.floor((size - dw) / 2), dy: Math.floor((size - dh) / 2), dw, dh };
}

/** True for a PNG that is exactly 64x64 (signature + IHDR), the only thing Minecraft accepts as server-icon.png. */
export function isValidServerIconPng(buf: Uint8Array): boolean {
  if (buf.length < 33 || buf.length > 512 * 1024) return false;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((b, i) => buf[i] === b)) return false;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const ihdr = String.fromCharCode(buf[12], buf[13], buf[14], buf[15]) === "IHDR";
  return ihdr && view.getUint32(16) === 64 && view.getUint32(20) === 64;
}

/* ───── zip safety ───── */

export const ZIP_MAX_ENTRIES = 5000;
export const ZIP_MAX_ENTRY_BYTES = 256 * 1024 * 1024;
export const ZIP_MAX_TOTAL_BYTES = 1024 * 1024 * 1024;
export const ZIP_MAX_PATH_LENGTH = 240;
export const ZIP_MAX_DEPTH = 24;

/**
 * Validates one archive (or dropped-folder) path. Returns the clean "a/b/c" form (no leading or trailing slash),
 * or null for anything that could leave the target folder: absolute paths, drive letters, "..", backslash tricks, NUL.
 */
export function safeRelativePath(name: string): string | null {
  if (typeof name !== "string" || !name || name.length > ZIP_MAX_PATH_LENGTH) return null;
  if (/[\0\r\n]/.test(name) || name.includes("\\")) return null;
  if (name.startsWith("/") || /^[a-zA-Z]:/.test(name)) return null;
  const parts = name.split("/");
  if (parts[parts.length - 1] === "") parts.pop(); // folder entries end in "/"
  if (!parts.length || parts.length > ZIP_MAX_DEPTH) return null;
  for (const p of parts) if (!p || p === "." || p === "..") return null;
  return parts.join("/");
}

export type ZipEntryInfo = { name: string; size: number };

/** Entry-count / size caps for an archive about to be unpacked. Returns an error message, or null when fine. */
export function checkZipEntries(entries: readonly ZipEntryInfo[]): string | null {
  if (!entries.length) return "That .zip is empty";
  if (entries.length > ZIP_MAX_ENTRIES) return `That .zip has more than ${ZIP_MAX_ENTRIES} entries`;
  let total = 0;
  for (const e of entries) {
    if (safeRelativePath(e.name) === null) return "That .zip contains an unsafe path and was not extracted";
    if (!Number.isFinite(e.size) || e.size < 0 || e.size > ZIP_MAX_ENTRY_BYTES) return "A file inside that .zip is too large";
    total += e.size;
    if (total > ZIP_MAX_TOTAL_BYTES) return "That .zip would unpack to more than 1 GB";
  }
  return null;
}

/* ───── restore confirmation ───── */

export const RESTORE_CONFIRM_PHRASE = "RESTORE";

/** The typed phrase counts when it matches ignoring case and surrounding spaces. */
export function isRestorePhrase(typed: string): boolean {
  return typed.trim().toUpperCase() === RESTORE_CONFIRM_PHRASE;
}

/** Server-side gate: a world import only runs with an explicit `confirmed=true` flag. */
export function isRestoreConfirmed(value: unknown): boolean {
  return value === "true";
}

/** Why a dropped world/backup .zip can't be applied right now, or null when it can. */
export function restoreBlockReason(s: { canBackups: boolean; billingState: string; suspendedReason: string | null; status: string; isExternal: boolean }): string | null {
  if (!s.canBackups) return "You don't have permission to restore backups on this server";
  if (s.isExternal) return "Restoring isn't available for externally managed servers";
  if (s.billingState !== "ACTIVE") return "This server is locked for payment, renew it before restoring a world";
  if (s.suspendedReason) return "This server is suspended, so its world can't be replaced right now";
  if (s.status === "INSTALLING") return "The server is still installing, try again in a moment";
  return null;
}
