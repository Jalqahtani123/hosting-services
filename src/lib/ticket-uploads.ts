import path from "node:path";
import { sniffImage } from "./image-sniff";
import { MAX_TICKET_IMAGE_BYTES } from "./ticket-upload-limits";

export * from "./ticket-upload-limits";

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
export const extForMime = (mime: string) => EXT[mime] ?? null;

export type Checked = { ok: true; mime: "image/png" | "image/jpeg" | "image/webp"; ext: string } | { ok: false; error: string };

/** Checks one uploaded file by its real bytes, never by the browser's MIME type or the file name. */
export function checkImage(name: string, bytes: Uint8Array): Checked {
  if (bytes.length === 0) return { ok: false, error: `${name} is empty` };
  if (bytes.length > MAX_TICKET_IMAGE_BYTES) return { ok: false, error: `${name} is over 5 MB` };
  const mime = sniffImage(bytes);
  if (!mime) return { ok: false, error: `${name} is not a PNG, JPG or WebP image` };
  return { ok: true, mime, ext: EXT[mime] };
}

/** A display-safe file name: no path parts, no control characters, bounded length. */
export function safeDisplayName(name: string, ext: string): string {
  const base = path.basename(name.replace(/\\/g, "/")).replace(/[^\w.\- ()]/g, "_").slice(0, 80).replace(/^\.+/, "");
  const stem = base.replace(/\.[^.]*$/, "") || "screenshot";
  return `${stem}.${ext}`;
}

/** Resolves a stored attachment path and refuses anything outside the uploads folder. */
export function pathInside(root: string, stored: string): string | null {
  const resolved = path.resolve(stored);
  const base = path.resolve(root);
  return resolved === base || resolved.startsWith(base + path.sep) ? resolved : null;
}
