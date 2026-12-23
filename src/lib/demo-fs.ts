/**
 * Pure model of the demo panel's file manager: a small in-memory file system that looks like a Paper server folder.
 * Nothing here touches a disk, the network or the clock. Every function returns a new state and never mutates its input,
 * the same input always gives the same output (modified dates are fixed strings), and all user supplied names go
 * through sanitizeFileName so a path can never leave the tree ("..", slashes, control characters are removed).
 */
import { MAX_DEMO_FILE_BYTES, MAX_DEMO_TEMP_FILES, sanitizeFileName, type DemoFile } from "./demo-files";

export type FsNode = {
  /** Absolute path, always starts with "/" and never ends with one (except nothing: the root is not a node). */
  path: string;
  kind: "dir" | "file";
  /** Bytes. Folders carry 0 and are shown as "-". */
  size: number;
  /** Fixed display string, e.g. "2025-01-14 18:02". */
  modified: string;
  /** Text of an editable file. Binary files and large uploads have none. */
  content?: string;
  /** Added by the visitor with Upload (counts towards the temporary-file cap). */
  temp?: boolean;
  /** A plugin jar mirrored from the Plugins tab: renamed/removed there, not here. */
  managed?: boolean;
  /** A folder other parts of the demo depend on (/plugins): it cannot be renamed or deleted. */
  locked?: boolean;
  /** Created in the demo with New folder / New file (counts towards the visitor cap). */
  userMade?: boolean;
  /** A fixture file whose text the visitor saved (its text counts towards the memory cap). */
  edited?: boolean;
};
export type DemoFs = readonly FsNode[];

export type FsError = "invalidName" | "exists" | "tooMany" | "notFound" | "tooLarge" | "empty" | "tooManyTemp" | "managed" | "notEditable" | "protected";
export type FsResult = { ok: true; fs: DemoFs; path: string } | { ok: false; fs: DemoFs; error: FsError };

export const ROOT = "/";
/** Visitor-made folders, files and uploads together. Fixture nodes do not count. */
export const MAX_FS_USER_NODES = 60;
/** Hard ceiling for the whole tree, fixture included. */
export const MAX_FS_NODES = 200;
/** Largest text kept in memory for one file (also the largest upload that is read for the viewer). */
export const MAX_EDIT_CHARS = 256 * 1024;
export const MAX_VIEW_BYTES = 256 * 1024;
/** All edited and uploaded text together. */
export const MAX_TOTAL_USER_CHARS = 1_000_000;
export const MAX_UPLOAD_BYTES = MAX_DEMO_FILE_BYTES;
export const MAX_UPLOAD_FILES = MAX_DEMO_TEMP_FILES;
/** Shown for anything created or saved in this session; fixed so renders are deterministic. */
export const DEMO_NOW = "2025-01-15 09:30";

/** Same extensions as the real file manager. */
const EDITABLE = /\.(ya?ml|json|properties|txt|toml|cfg|conf|log|sk|ini|mcmeta|md)$/i;
export const isEditableName = (name: string) => EDITABLE.test(name);
/** Does picking this node open the text editor (an editable, non-managed file)? Anything else only shows its folder and highlights the row. */
export const opensInEditor = (n: FsNode) => n.kind === "file" && isEditableName(baseName(n.path)) && !n.managed;

const utf8Length = (s: string) => new TextEncoder().encode(s).length;

/* ── Paths ─────────────────────────────────────────────────────────────── */

export const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);
export function parentOf(p: string): string {
  const i = p.lastIndexOf("/");
  return i <= 0 ? ROOT : p.slice(0, i);
}
export const joinPath = (dir: string, name: string) => (dir === ROOT ? "" : dir) + "/" + name;
const isInside = (p: string, dir: string) => p === dir || p.startsWith(dir === ROOT ? "/" : dir + "/");

export function breadcrumbs(dir: string): { name: string; path: string }[] {
  const parts = dir.split("/").filter(Boolean);
  return parts.map((name, i) => ({ name, path: "/" + parts.slice(0, i + 1).join("/") }));
}

/** Folder-safe version of sanitizeFileName: null when nothing usable is left (empty, only dots/slashes, ...). */
export function cleanName(raw: string): string | null {
  const name = sanitizeFileName(raw);
  const fallback = sanitizeFileName("");
  return name === fallback && String(raw ?? "").trim() !== fallback ? null : name;
}

/* ── Fixture ───────────────────────────────────────────────────────────── */

const text = (path: string, modified: string, content: string): FsNode => ({ path, kind: "file", size: utf8Length(content), modified, content });
const bin = (path: string, modified: string, size: number): FsNode => ({ path, kind: "file", size, modified });
const dir = (path: string, modified: string): FsNode => ({ path, kind: "dir", size: 0, modified });

const SERVER_PROPERTIES = `#Minecraft server properties
motd=Demo SMP
server-port=25601
gamemode=survival
difficulty=normal
pvp=true
max-players=40
online-mode=true
white-list=false
view-distance=12
simulation-distance=8
allow-flight=false
enable-command-block=false
`;
const BUKKIT_YML = `settings:
  allow-end: true
  warn-on-overload: true
  connection-throttle: 4000
spawn-limits:
  monsters: 70
  animals: 10
ticks-per:
  animal-spawns: 400
  monster-spawns: 1
`;
const SPIGOT_YML = `config-version: 12
settings:
  save-user-cache-on-stop-only: false
  moved-wrongly-threshold: 0.0625
world-settings:
  default:
    view-distance: default
    mob-spawn-range: 6
    entity-activation-range:
      animals: 32
      monsters: 32
`;
const PAPER_GLOBAL_YML = `_version: 29
chunk-loading-basic:
  player-max-chunk-send-rate: 100.0
  player-max-chunk-load-rate: 100.0
timings:
  enabled: false
messages:
  kick:
    authentication-servers-down: <lang:multiplayer.disconnect.authservers_down>
`;
const LUCKPERMS_CONFIG = `# LuckPerms demo configuration
server: global
storage-method: h2
use-server-uuid-cache: false
log-notify: true
`;
const LATEST_LOG = `[12:00:01] [Server thread/INFO]: Starting minecraft server version 1.21.4
[12:00:04] [Server thread/INFO]: Loading properties
[12:00:07] [Server thread/INFO]: Preparing level "world"
[12:00:10] [Server thread/INFO]: Done (3.2s)! For help, type "help"
[12:00:14] [Server thread/INFO]: Steve joined the game
[12:00:15] [Server thread/INFO]: Alex joined the game
`;

/** Fresh copy of the starting tree. */
export function initialFs(): DemoFs {
  return [
    text("/server.properties", "2025-01-14 18:02", SERVER_PROPERTIES),
    text("/eula.txt", "2025-01-10 09:12", "#By changing the setting below to TRUE you are indicating your agreement to the Minecraft EULA.\neula=true\n"),
    text("/ops.json", "2025-01-12 20:41", '[\n  {\n    "name": "Alex",\n    "level": 4,\n    "bypassesPlayerLimit": false\n  }\n]\n'),
    text("/whitelist.json", "2025-01-12 20:41", "[]\n"),
    text("/bukkit.yml", "2025-01-10 09:12", BUKKIT_YML),
    text("/spigot.yml", "2025-01-10 09:12", SPIGOT_YML),
    dir("/config", "2025-01-10 09:12"),
    text("/config/paper-global.yml", "2025-01-10 09:12", PAPER_GLOBAL_YML),
    { ...dir("/plugins", "2025-01-13 16:20"), locked: true },
    dir("/plugins/LuckPerms", "2025-01-13 16:20"),
    text("/plugins/LuckPerms/config.yml", "2025-01-13 16:20", LUCKPERMS_CONFIG),
    dir("/world", "2025-01-14 18:00"),
    bin("/world/level.dat", "2025-01-14 18:00", 1_822),
    dir("/world/region", "2025-01-14 18:00"),
    bin("/world/region/r.0.0.mca", "2025-01-14 18:00", 4_227_072),
    bin("/world/region/r.-1.0.mca", "2025-01-14 17:58", 3_837_952),
    dir("/logs", "2025-01-15 08:00"),
    text("/logs/latest.log", "2025-01-15 08:00", LATEST_LOG),
    dir("/backups", "2025-01-14 03:00"),
    bin("/backups/backup-2025-01-13.zip", "2025-01-13 03:00", 31_457_280),
    bin("/backups/backup-2025-01-14.zip", "2025-01-14 03:00", 32_212_254),
    bin("/server.jar", "2025-01-10 09:10", 49_283_072),
  ];
}

/* ── Queries ───────────────────────────────────────────────────────────── */

const byPath = (fs: DemoFs, path: string) => fs.find((n) => n.path === path);
export const getNode = byPath;
export const dirExists = (fs: DemoFs, d: string) => d === ROOT || byPath(fs, d)?.kind === "dir";

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Direct children of a folder: folders first, then files, each sorted by name (case-insensitive, then exact). */
export function listDir(fs: DemoFs, d: string): FsNode[] {
  return fs
    .filter((n) => parentOf(n.path) === d && n.path !== ROOT)
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "dir" ? -1 : 1) || cmp(baseName(a.path).toLowerCase(), baseName(b.path).toLowerCase()) || cmp(baseName(a.path), baseName(b.path)));
}

const userCount = (fs: DemoFs) => fs.filter((n) => n.temp || n.userMade).length;
const tempCount = (fs: DemoFs) => fs.filter((n) => n.temp).length;
const countsChars = (n: FsNode) => n.temp || n.userMade || n.edited;
const userChars = (fs: DemoFs) => fs.reduce((sum, n) => sum + (countsChars(n) ? (n.content?.length ?? 0) : 0), 0);

export function fsTotals(fs: DemoFs): { files: number; folders: number; bytes: number } {
  return { files: fs.filter((n) => n.kind === "file").length, folders: fs.filter((n) => n.kind === "dir").length, bytes: fs.reduce((s, n) => s + n.size, 0) };
}

/* ── Mutations ─────────────────────────────────────────────────────────── */

const fail = (fs: DemoFs, error: FsError): FsResult => ({ ok: false, fs, error });
/** Lower-case "x.jar" identity of a plugin jar, whether it is enabled ("x.jar") or disabled ("x.jar.disabled"). */
const jarKey = (name: string) => (name.toLowerCase().endsWith(".jar.disabled") ? name.toLowerCase().slice(0, -".disabled".length) : name.toLowerCase());

/** Names the Plugins tab owns in /plugins (both the enabled and the disabled spelling). Pass it as `reserved` so nothing can shadow a mirrored jar. */
export const reservedJarNames = (jars: readonly DemoFile[]): ReadonlySet<string> => new Set(jars.map((j) => jarKey(j.name)));

const taken = (fs: DemoFs, d: string, name: string, except?: string, reserved?: ReadonlySet<string>) =>
  fs.some((n) => n.path !== except && parentOf(n.path) === d && baseName(n.path).toLowerCase() === name.toLowerCase()) || (d === "/plugins" && !!reserved?.has(jarKey(name)));

function add(fs: DemoFs, d: string, rawName: string, make: (path: string) => FsNode, reserved?: ReadonlySet<string>): FsResult {
  if (!dirExists(fs, d)) return fail(fs, "notFound");
  const name = cleanName(rawName);
  if (!name) return fail(fs, "invalidName");
  if (taken(fs, d, name, undefined, reserved)) return fail(fs, "exists");
  if (userCount(fs) >= MAX_FS_USER_NODES || fs.length >= MAX_FS_NODES) return fail(fs, "tooMany");
  const node = make(joinPath(d, name));
  return { ok: true, fs: [...fs, node], path: node.path };
}

export const createFolder = (fs: DemoFs, d: string, rawName: string, reserved?: ReadonlySet<string>): FsResult =>
  add(fs, d, rawName, (path) => ({ path, kind: "dir", size: 0, modified: DEMO_NOW, userMade: true }), reserved);

/** An empty file. Only names the viewer can open are accepted so a new file can always be edited straight away. */
export function createFile(fs: DemoFs, d: string, rawName: string, reserved?: ReadonlySet<string>): FsResult {
  const name = cleanName(rawName);
  if (name && !isEditableName(name)) return fail(fs, "notEditable");
  return add(fs, d, rawName, (path) => ({ path, kind: "file", size: 0, modified: DEMO_NOW, content: "", userMade: true }), reserved);
}

/** Renames a file or folder inside its own folder; descendants of a folder follow. */
export function renameNode(fs: DemoFs, path: string, rawName: string, reserved?: ReadonlySet<string>): FsResult {
  const node = byPath(fs, path);
  if (!node) return fail(fs, "notFound");
  if (node.managed) return fail(fs, "managed");
  if (node.locked) return fail(fs, "protected");
  const name = cleanName(rawName);
  if (!name) return fail(fs, "invalidName");
  const d = parentOf(path);
  if (taken(fs, d, name, path, reserved)) return fail(fs, "exists");
  const to = joinPath(d, name);
  if (to === path) return { ok: true, fs, path };
  const next = fs.map((n) => (isInside(n.path, path) ? { ...n, path: to + n.path.slice(path.length), ...(n.path === path ? { modified: DEMO_NOW } : {}) } : n));
  return { ok: true, fs: next, path: to };
}

/** Why one item of a move was left where it is. Each has a `demo.fm.move.reason.<reason>` text. */
export type MoveSkipReason = "notFound" | "managed" | "protected" | "same" | "self" | "exists" | "reserved";
export type MoveResult = { fs: DemoFs; /** New paths of the items that moved, in processing order. */ moved: string[]; skipped: { path: string; reason: MoveSkipReason }[] };

/** An absolute path made only of plain segments: no "", "." or ".." parts, so nothing can climb out of the tree. */
const isCleanPath = (p: unknown): p is string => typeof p === "string" && p.startsWith("/") && p.length > 1 && !p.endsWith("/") && p.split("/").slice(1).every((s) => s !== "" && s !== "." && s !== "..");

/**
 * Moves files and folders into another existing folder; descendants of a folder keep their place below it. Nothing is
 * overwritten and nothing is renamed: a name that is already taken in the destination (case-insensitive) is skipped as
 * "exists", a name a Plugins-tab jar owns in /plugins as "reserved". Managed jars and locked folders never move, a folder
 * never moves into itself or below itself, and moving into the folder an item already sits in is a no-op ("same").
 * Items are handled in sorted order and one at a time against the evolving tree, so the result is deterministic. Counts
 * and caps are unaffected because only paths change. An unusable destination skips every item as "notFound".
 */
export function moveNodes(fs: DemoFs, paths: readonly string[], destDir: string, opts: { reserved?: ReadonlySet<string> } = {}): MoveResult {
  const unique = [...new Set(paths)].sort(cmp);
  const destOk = destDir === ROOT || (isCleanPath(destDir) && dirExists(fs, destDir));
  // an item inside another selected item travels with it
  const top = unique.filter((p) => !unique.some((q) => q !== p && isCleanPath(q) && isInside(p, q)));
  let cur = fs;
  const moved: string[] = [];
  const skipped: MoveResult["skipped"] = [];
  for (const path of top) {
    const node = isCleanPath(path) ? byPath(cur, path) : undefined;
    const name = baseName(path);
    const clash = cur.some((n) => parentOf(n.path) === destDir && baseName(n.path).toLowerCase() === name.toLowerCase());
    let reason: MoveSkipReason | null = null;
    if (!destOk || !node) reason = "notFound";
    else if (node.managed) reason = "managed";
    else if (node.locked) reason = "protected";
    else if (parentOf(path) === destDir) reason = "same";
    else if (isInside(destDir, path)) reason = "self";
    else if (clash) reason = "exists";
    else if (destDir === "/plugins" && opts.reserved?.has(jarKey(name))) reason = "reserved";
    if (reason) {
      skipped.push({ path, reason });
      continue;
    }
    const to = joinPath(destDir, name);
    cur = cur.map((n) => (isInside(n.path, path) ? { ...n, path: to + n.path.slice(path.length) } : n));
    moved.push(to);
  }
  return { fs: moved.length ? cur : fs, moved, skipped };
}

/** Every folder as a flat, depth-first list for a destination picker: the root first, then folders sorted by name at each level. */
export function folderList(fs: DemoFs): { path: string; depth: number }[] {
  const out: { path: string; depth: number }[] = [{ path: ROOT, depth: 0 }];
  const walk = (d: string, depth: number) => {
    for (const n of listDir(fs, d)) {
      if (n.kind !== "dir") continue;
      out.push({ path: n.path, depth });
      walk(n.path, depth + 1);
    }
  };
  walk(ROOT, 1);
  return out;
}

/** Removes the given paths and everything below them. Managed plugin jars and locked folders (/plugins) are skipped. */
export function deleteNodes(fs: DemoFs, paths: readonly string[]): DemoFs {
  const doomed = paths.filter((p) => { const n = byPath(fs, p); return !n?.managed && !n?.locked; });
  return fs.filter((n) => !doomed.some((p) => isInside(n.path, p)));
}

/** Saves the text of an existing editable file. */
export function saveFile(fs: DemoFs, path: string, content: string): FsResult {
  const node = byPath(fs, path);
  if (!node || node.kind !== "file") return fail(fs, "notFound");
  if (!isEditableName(baseName(path)) || node.managed) return fail(fs, "notEditable");
  if (content.length > MAX_EDIT_CHARS) return fail(fs, "tooLarge");
  const own = countsChars(node) ? (node.content?.length ?? 0) : 0;
  if (userChars(fs) - own + content.length > MAX_TOTAL_USER_CHARS) return fail(fs, "tooLarge");
  const next = fs.map((n) => (n.path === path ? { ...n, content, size: utf8Length(content), modified: DEMO_NOW, edited: true } : n));
  return { ok: true, fs: next, path };
}

export type UploadInput = { name: string; size: number; /** Text of a small editable file, read by the caller. */ text?: string };

/** Adds one temporary file to a folder. Same caps as the old demo list: empty, over 10 MiB and more than 8 uploads are refused. */
export function uploadFile(fs: DemoFs, d: string, input: UploadInput, reserved?: ReadonlySet<string>): FsResult {
  if (!dirExists(fs, d)) return fail(fs, "notFound");
  if (!Number.isFinite(input.size) || input.size <= 0) return fail(fs, "empty");
  if (input.size > MAX_UPLOAD_BYTES) return fail(fs, "tooLarge");
  if (tempCount(fs) >= MAX_UPLOAD_FILES) return fail(fs, "tooManyTemp");
  if (userCount(fs) >= MAX_FS_USER_NODES || fs.length >= MAX_FS_NODES) return fail(fs, "tooMany");
  let name = sanitizeFileName(input.name);
  if (taken(fs, d, name, undefined, reserved)) {
    const m = name.match(/^(.*?)(\.[A-Za-z0-9]{1,8})?$/);
    const base = m?.[1] || name;
    const ext = m?.[2] ?? "";
    let n = 2;
    while (taken(fs, d, `${base} (${n})${ext}`, undefined, reserved)) n++;
    name = `${base} (${n})${ext}`;
  }
  const viewable = isEditableName(name) && input.text !== undefined && input.size <= MAX_VIEW_BYTES && input.text.length <= MAX_EDIT_CHARS && userChars(fs) + input.text.length <= MAX_TOTAL_USER_CHARS;
  const node: FsNode = { path: joinPath(d, name), kind: "file", size: input.size, modified: DEMO_NOW, temp: true, ...(viewable ? { content: input.text } : {}) };
  return { ok: true, fs: [...fs, node], path: node.path };
}

/** Lower-case ".jar" identities of every direct child of /plugins (file or folder) that was NOT mirrored from the Plugins tab (uploaded or created in the file manager). The Plugins tab treats them as taken. */
export function unmanagedJarKeys(fs: DemoFs): ReadonlySet<string> {
  return new Set(fs.filter((n) => !n.managed && parentOf(n.path) === "/plugins").map((n) => jarKey(baseName(n.path))));
}

/**
 * The tree as the file manager shows it: the jars of the Plugins tab appear in /plugins (as .jar / .jar.disabled) as
 * managed nodes, so toggling a plugin renames its file here too. A managed row is never dropped. Names are reserved in
 * both directions (reservedJarNames for the file manager, unmanagedJarKeys for the Plugins tab), so an unmanaged file
 * cannot normally collide with one; if it ever did, the managed row wins and the colliding stored file stays out of the view.
 */
export function withPluginJars(fs: DemoFs, jars: readonly DemoFile[]): DemoFs {
  const reserved = reservedJarNames(jars);
  const rest = fs.filter((n) => !n.managed && !(parentOf(n.path) === "/plugins" && reserved.has(jarKey(baseName(n.path)))));
  const mirrored = jars.map<FsNode>((j) => ({ path: joinPath("/plugins", j.name), kind: "file", size: j.size, modified: j.temp ? DEMO_NOW : "2025-01-13 16:20", managed: true }));
  return [...rest, ...mirrored];
}
