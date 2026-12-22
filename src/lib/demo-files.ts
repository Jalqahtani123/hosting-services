/**
 * Pure model of the demo panel's "Server files" list. Only a name, a size and an enabled/disabled flag are kept, never
 * file contents, and nothing leaves the browser. Deterministic: no clock, no random source, ids come from a counter.
 * A jar is enabled when its name ends in ".jar" and disabled when it ends in ".jar.disabled".
 */

export type DemoFile = { id: string; name: string; size: number; temp: boolean };

export const MAX_DEMO_FILES = 12;
export const MAX_DEMO_TEMP_FILES = 8;
export const MAX_DEMO_FILE_BYTES = 10 * 1024 * 1024;
export type DemoLimits = { maxFiles: number; maxTemp: number; maxBytes: number };
export const DEFAULT_LIMITS: DemoLimits = { maxFiles: MAX_DEMO_FILES, maxTemp: MAX_DEMO_TEMP_FILES, maxBytes: MAX_DEMO_FILE_BYTES };
export const MAX_DEMO_NAME_LENGTH = 48;
export const MOCK_FILE_BASE = "MyPlugin-1.";
const MOCK_FILE_BYTES = 184_320;
const FALLBACK_NAME = "unnamed-file";

export type DemoFileError = "empty" | "tooLarge" | "tooMany" | "tooManyTemp";
export type AddFileResult = { ok: true; files: DemoFile[]; added: DemoFile } | { ok: false; files: DemoFile[]; error: DemoFileError };

const INITIAL: readonly DemoFile[] = [
  { id: "base-luckperms", name: "LuckPerms-5.4.jar", size: 1_258_291, temp: false },
  { id: "base-worldedit", name: "WorldEdit-7.3.jar", size: 4_089_446, temp: false },
  { id: "base-essentialsx", name: "EssentialsX-2.20.jar", size: 1_468_006, temp: false },
  { id: "base-geyser", name: "Geyser-Spigot.jar.disabled", size: 9_437_184, temp: false },
];

/** Fresh copy of the starting list (used for the first render and by Reset Demo). */
export function resetDemoFiles(): DemoFile[] {
  return INITIAL.map((f) => ({ ...f }));
}

export const DISABLED_SUFFIX = ".disabled";
const lower = (n: string) => n.toLowerCase();
export const isEnabled = (f: DemoFile) => lower(f.name).endsWith(".jar");
export const isToggleable = (f: DemoFile) => lower(f.name).endsWith(".jar") || lower(f.name).endsWith(".jar.disabled");
/** Identity of a file ignoring case and the enabled/disabled state, so "x.jar" and "x.jar.disabled" are the same plugin. */
const baseKey = (name: string) => (lower(name).endsWith(".jar.disabled") ? lower(name).slice(0, -DISABLED_SUFFIX.length) : lower(name));

/** Splits a disabled jar into its name and the real-case ".disabled" suffix; every other file has no suffix. */
export function splitDisabledName(f: DemoFile): { base: string; suffix: string } {
  if (!isToggleable(f) || isEnabled(f)) return { base: f.name, suffix: "" };
  return { base: f.name.slice(0, -DISABLED_SUFFIX.length), suffix: f.name.slice(-DISABLED_SUFFIX.length) };
}

/** Renames .jar <-> .jar.disabled (any letter case, kept as typed); other files and unknown ids are returned unchanged. */
export function toggleDemoFile(files: readonly DemoFile[], id: string): DemoFile[] {
  return files.map((f) => {
    if (f.id !== id) return f;
    if (lower(f.name).endsWith(".jar.disabled")) return { ...f, name: f.name.slice(0, -DISABLED_SUFFIX.length) };
    if (lower(f.name).endsWith(".jar")) return { ...f, name: f.name + DISABLED_SUFFIX };
    return f;
  });
}

export function enabledCount(files: readonly DemoFile[]): { enabled: number; total: number } {
  const jars = files.filter(isToggleable);
  return { enabled: jars.filter(isEnabled).length, total: jars.length };
}

/** Splits "name.jar.disabled" / "name.jar" / "name.txt" into base and extension (extension may be empty). */
function splitExt(name: string): { base: string; ext: string } {
  const m = name.match(/^(.*?)(\.jar\.disabled|\.[A-Za-z0-9]{1,8})$/i);
  return m && m[1] ? { base: m[1], ext: m[2] } : { base: name, ext: "" };
}

/**
 * A safe display name for a user-supplied file name: keeps only the last path segment, removes control characters,
 * folds accents, turns anything else outside [A-Za-z0-9._()+ -] into "_", collapses whitespace, drops leading dots
 * and limits the length while keeping the extension. Never returns an empty string.
 */
export function sanitizeFileName(raw: string): string {
  const segments = String(raw ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .split(/[\\/]+/)
    .filter((s) => s.trim() !== "");
  let name = (segments[segments.length - 1] ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9._()+ -]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+/, "")
    .trim();
  if (name.length > MAX_DEMO_NAME_LENGTH) {
    const { base, ext } = splitExt(name);
    name = ext.length < MAX_DEMO_NAME_LENGTH ? base.slice(0, MAX_DEMO_NAME_LENGTH - ext.length) + ext : name.slice(0, MAX_DEMO_NAME_LENGTH);
  }
  name = name.replace(/[.\s]+$/, "");
  return name || FALLBACK_NAME;
}

/** "a.jar" taken twice becomes "a (2).jar", then "a (3).jar" (case-insensitive, enabled/disabled counts as the same file). */
function uniqueName(name: string, files: readonly DemoFile[], extraTaken?: ReadonlySet<string>): string {
  const taken = new Set([...files.map((f) => baseKey(f.name)), ...(extraTaken ?? [])]);
  if (!taken.has(baseKey(name))) return name;
  const { base, ext } = splitExt(name);
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const candidate = base.slice(0, Math.max(1, MAX_DEMO_NAME_LENGTH - ext.length - suffix.length)) + suffix + ext;
    if (!taken.has(baseKey(candidate))) return candidate;
  }
}

function nextTempId(files: readonly DemoFile[]): string {
  let max = 0;
  for (const f of files) {
    const m = f.id.match(/^tmp-(\d+)$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `tmp-${max + 1}`;
}

/** Adds a temporary file (name and size only). Rejects empty or oversized files and enforces the list caps. */
/** `extraTaken` holds baseKeys (lower case, ".jar" spelling) of files that already sit in /plugins without being on this list (uploaded in the file manager): they count as taken too. */
export function addDemoFile(files: readonly DemoFile[], input: { name: string; size: number }, limits: DemoLimits = DEFAULT_LIMITS, extraTaken?: ReadonlySet<string>): AddFileResult {
  const list = [...files];
  const size = typeof input.size === "number" ? Math.floor(input.size) : Number.NaN;
  if (Number.isNaN(size) || size <= 0) return { ok: false, files: list, error: "empty" };
  if (size > limits.maxBytes) return { ok: false, files: list, error: "tooLarge" };
  if (list.filter((f) => f.temp).length >= limits.maxTemp) return { ok: false, files: list, error: "tooManyTemp" };
  if (list.length >= limits.maxFiles) return { ok: false, files: list, error: "tooMany" };
  const added: DemoFile = { id: nextTempId(list), name: uniqueName(sanitizeFileName(input.name), list, extraTaken), size, temp: true };
  return { ok: true, files: [...list, added], added };
}

/** Adds "MyPlugin-1.0.jar", then "MyPlugin-1.1.jar", ... (first free number, so it is deterministic). */
export function createMockFile(files: readonly DemoFile[], limits: DemoLimits = DEFAULT_LIMITS, extraTaken?: ReadonlySet<string>): AddFileResult {
  const taken = new Set([...files.map((f) => baseKey(f.name)), ...(extraTaken ?? [])]);
  let n = 0;
  while (taken.has(`${MOCK_FILE_BASE}${n}.jar`.toLowerCase())) n++;
  return addDemoFile(files, { name: `${MOCK_FILE_BASE}${n}.jar`, size: MOCK_FILE_BYTES + n * 4096 }, limits, extraTaken);
}

/** Removes a temporary file; the starting files cannot be removed. */
export function removeDemoFile(files: readonly DemoFile[], id: string): DemoFile[] {
  return files.filter((f) => f.id !== id || !f.temp);
}

/** True when a jar for this catalogue entry (matched on the part before the first "-") is already in the list. */
export function hasAddonFile(files: readonly DemoFile[], addonFile: string): boolean {
  const key = addonFile.split("-")[0].toLowerCase();
  return files.some((f) => isToggleable(f) && f.name.split("-")[0].toLowerCase().replace(/\.jar(\.disabled)?$/i, "") === key);
}
