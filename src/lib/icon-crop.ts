/**
 * Pure maths behind the server-icon cropper (no DOM): where the picture sits inside the square frame, zoom and pan limits,
 * rotation and the canvas transform that renders it. Works in "rotated image" pixels: the source after the 90-degree turns.
 */
import { MAX_ICON_SOURCE_PIXELS } from "./dnd-helpers";

export const ICON_SIZE = 64;
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 8;
/** Largest file we try to decode (the pixel cap protects memory, this protects the upload read). */
export const ICON_MAX_FILE_BYTES = 30 * 1024 * 1024;

export type CropMode = "fill" | "fit";
export type Rotation = 0 | 90 | 180 | 270;
export type CropView = { mode: CropMode; zoom: number; cx: number; cy: number; rotation: Rotation };
export type IconErrorCode = "tooBig" | "empty" | "decode" | "encode";

/** Why a source cannot be used, or null: unreadable size, empty, or above the pixel cap. */
export function sourceProblem(w: number, h: number): IconErrorCode | null {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return "empty";
  return w * h > MAX_ICON_SOURCE_PIXELS ? "tooBig" : null;
}

/** Size of the image after the rotation. */
export function rotatedSize(w: number, h: number, rotation: Rotation): { w: number; h: number } {
  return rotation === 90 || rotation === 270 ? { w: h, h: w } : { w, h };
}

/** Scale at zoom 1: "fill" covers the whole frame, "fit" shows the whole picture. */
export function baseScale(mode: CropMode, w: number, h: number, size = ICON_SIZE): number {
  return mode === "fill" ? Math.max(size / w, size / h) : Math.min(size / w, size / h);
}

export const clampZoom = (z: number): number => (Number.isFinite(z) ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) : ZOOM_MIN);

/** Keeps the picture covering the frame (or centred when it is smaller than the frame). */
export function clampCenter(view: CropView, srcW: number, srcH: number, size = ICON_SIZE): CropView {
  const r = rotatedSize(srcW, srcH, view.rotation);
  const scale = baseScale(view.mode, r.w, r.h, size) * view.zoom;
  const axis = (c: number, len: number) => {
    const half = size / scale / 2;
    if (len * scale <= size) return len / 2;
    return Math.min(len - half, Math.max(half, Number.isFinite(c) ? c : len / 2));
  };
  return { ...view, cx: axis(view.cx, r.w), cy: axis(view.cy, r.h) };
}

/** Centred view at zoom 1. */
export function initialView(mode: CropMode, srcW: number, srcH: number, rotation: Rotation = 0): CropView {
  const r = rotatedSize(srcW, srcH, rotation);
  return { mode, zoom: 1, cx: r.w / 2, cy: r.h / 2, rotation };
}

export function setZoom(view: CropView, zoom: number, srcW: number, srcH: number, size = ICON_SIZE): CropView {
  return clampCenter({ ...view, zoom: clampZoom(zoom) }, srcW, srcH, size);
}

/** Multiplies the zoom (wheel, pinch, +/-). */
export function zoomBy(view: CropView, factor: number, srcW: number, srcH: number, size = ICON_SIZE): CropView {
  return setZoom(view, view.zoom * factor, srcW, srcH, size);
}

/** Moves the picture by (dx, dy) output pixels: dragging right shows more of the left side. */
export function panBy(view: CropView, dx: number, dy: number, srcW: number, srcH: number, size = ICON_SIZE): CropView {
  const r = rotatedSize(srcW, srcH, view.rotation);
  const scale = baseScale(view.mode, r.w, r.h, size) * view.zoom;
  return clampCenter({ ...view, cx: view.cx - dx / scale, cy: view.cy - dy / scale }, srcW, srcH, size);
}

/** Turns the picture a quarter turn clockwise and re-centres it, keeping the zoom. */
export function rotateView(view: CropView, srcW: number, srcH: number, size = ICON_SIZE): CropView {
  const rotation = ((view.rotation + 90) % 360) as Rotation;
  return clampCenter({ ...initialView(view.mode, srcW, srcH, rotation), zoom: view.zoom }, srcW, srcH, size);
}

/** Changes fit / fill, back to a centred zoom 1. */
export function switchMode(view: CropView, mode: CropMode, srcW: number, srcH: number): CropView {
  return initialView(mode, srcW, srcH, view.rotation);
}

export type Transform = { a: number; b: number; c: number; d: number; e: number; f: number };

/** Canvas setTransform arguments that draw the un-rotated source at (0,0) into a `size` square for this view. */
export function cropTransform(view: CropView, srcW: number, srcH: number, size = ICON_SIZE): Transform {
  const v = clampCenter(view, srcW, srcH, size);
  const r = rotatedSize(srcW, srcH, v.rotation);
  const scale = baseScale(v.mode, r.w, r.h, size) * v.zoom;
  // original -> rotated image (clockwise quarter turns)
  const R: Transform = v.rotation === 90 ? { a: 0, b: 1, c: -1, d: 0, e: srcH, f: 0 } : v.rotation === 180 ? { a: -1, b: 0, c: 0, d: -1, e: srcW, f: srcH } : v.rotation === 270 ? { a: 0, b: -1, c: 1, d: 0, e: 0, f: srcW } : { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  return { a: scale * R.a, b: scale * R.b, c: scale * R.c, d: scale * R.d, e: scale * R.e + size / 2 - v.cx * scale, f: scale * R.f + size / 2 - v.cy * scale };
}

/** Maps a source point through the transform (used by tests and the grid overlay). */
export function applyTransform(t: Transform, x: number, y: number): { x: number; y: number } {
  return { x: t.a * x + t.c * y + t.e, y: t.b * x + t.d * y + t.f };
}

/** Longest side we keep while editing: bigger pictures are halved first so the 64 px result is smoothly downscaled and memory stays small. */
export const EDIT_SOURCE_MAX_SIDE = 1024;

/** How many halvings bring the longest side down to `limit` or below (0 when it already fits). */
export function downscaleSteps(longestSide: number, limit = EDIT_SOURCE_MAX_SIDE): number {
  let steps = 0;
  for (let side = longestSide; side > limit && steps < 16; side /= 2) steps++;
  return steps;
}

const HEX = /^#[0-9a-f]{6}$/i;
/** Background for letterboxing: "transparent" or a #rrggbb colour; anything else is treated as transparent. */
export function iconBackground(value: string): string | null {
  return HEX.test(value) ? value : null;
}

/** Keyboard step in output pixels for the arrow keys; shift moves faster. */
export const PAN_STEP = 2;
export const PAN_STEP_FAST = 8;

/** Bytes of a file's start that are enough to read its dimensions (JPEG may carry a large EXIF block before the frame header). */
export const SNIFF_BYTES = 256 * 1024;

/** Width and height read from a PNG, GIF, JPEG or WebP header without decoding, or null for anything else (SVG, truncated, unknown). */
export function sniffImageSize(b: Uint8Array): { w: number; h: number } | null {
  const be16 = (i: number) => (b[i] << 8) | b[i + 1];
  const le16 = (i: number) => b[i] | (b[i + 1] << 8);
  const be32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const ascii = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  if (b.length >= 24 && b[0] === 0x89 && ascii(1, 3) === "PNG") return { w: be32(16), h: be32(20) };
  if (b.length >= 10 && ascii(0, 4) === "GIF8") return { w: le16(6), h: le16(8) };
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) { i++; continue; }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { w: be16(i + 7), h: be16(i + 5) };
      i += 2 + be16(i + 2);
    }
    return null;
  }
  if (b.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const kind = ascii(12, 4);
    if (kind === "VP8X") return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (kind === "VP8L" && b[20] === 0x2f) return { w: 1 + (b[21] | ((b[22] & 0x3f) << 8)), h: 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0f) << 10)) };
    if (kind === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return { w: le16(26) & 0x3fff, h: le16(28) & 0x3fff };
  }
  return null;
}
