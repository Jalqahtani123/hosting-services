/** Pinned folders in the file manager (pure): path clean-up, toggle with a cap, defaults and safe loading. */

export const MAX_PINS = 8;
export const DEFAULT_PIN_FOLDERS = ["plugins", "mods", "world", "config"] as const;

export const pinsKey = (serverId: string) => `driftpvp.pins.${serverId}`;

/** "plugins/", "/a//b/./c", "\\world" -> "/plugins", "/a/b/c", "/world". The root and anything unusable -> null. */
export function normalizePinPath(input: string): string | null {
  if (typeof input !== "string" || input.length > 300 || /[^\x20-\uffff]/.test(input)) return null;
  const parts: string[] = [];
  for (const seg of input.replace(/\\/g, "/").split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  if (!parts.length) return null;
  const path = "/" + parts.join("/");
  return path.length <= 200 ? path : null;
}

export type PinToggle = { pins: string[]; pinned: boolean; changed: boolean; reason?: "invalid" | "full" };

/** Adds the folder, or removes it when already pinned. A ninth pin is refused (`reason: "full"`), the list is never reordered. */
export function togglePin(pins: string[], path: string): PinToggle {
  const clean = sanitizePins(pins);
  const p = normalizePinPath(path);
  if (!p) return { pins: clean, pinned: false, changed: false, reason: "invalid" };
  if (clean.includes(p)) return { pins: clean.filter((x) => x !== p), pinned: false, changed: true };
  if (clean.length >= MAX_PINS) return { pins: clean, pinned: false, changed: false, reason: "full" };
  return { pins: [...clean, p], pinned: true, changed: true };
}

export function isPinned(pins: string[], path: string): boolean {
  const p = normalizePinPath(path);
  return !!p && pins.includes(p);
}

/** Anything read from storage -> a clean, de-duplicated list of at most MAX_PINS folders. */
export function sanitizePins(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const p = typeof item === "string" ? normalizePinPath(item) : null;
    if (p && !out.includes(p)) out.push(p);
    if (out.length >= MAX_PINS) break;
  }
  return out;
}

/** The starter pins: plugins, mods, world and config, but only the ones that exist in the server root. */
export function defaultPins(rootFolderNames: string[]): string[] {
  const have = new Set(rootFolderNames.map((n) => n.toLowerCase()));
  return DEFAULT_PIN_FOLDERS.filter((f) => have.has(f)).map((f) => `/${f}`);
}

/** localStorage text -> pins, or null when nothing valid is stored (the defaults apply then). */
export function parseStoredPins(text: string | null): string[] | null {
  if (text === null) return null;
  try {
    const raw: unknown = JSON.parse(text);
    return Array.isArray(raw) ? sanitizePins(raw) : null;
  } catch {
    return null;
  }
}
