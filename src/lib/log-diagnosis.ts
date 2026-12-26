import { detectOom } from "./crash-diagnosis";
import { isPlayerText, isRuntimeLine, trustedLine } from "./player-text";
import { JAVA_VERSIONS } from "./java";

/**
 * Turns console / crash text into plain-English findings with a one-click fix (pure, client-safe).
 * Findings are built from fixed wording plus a few sanitised tokens (plugin names, class names, counts), so a host path
 * or any other internal text in the log can never leak into what a customer sees.
 */

export type DiagnosisSeverity = "bad" | "warn" | "info";
/** The panel tools a finding can send the customer to (a subset of the panel's ToolId). */
export type DiagnosisTool = "console" | "files" | "plugins" | "properties" | "java" | "billing" | "profiler" | "backups" | "versions";
export type DiagnosisAction = "setJava" | "acceptEula" | "openBilling" | "openFiles" | "openPlugins" | "openProperties";
export type DiagnosisFix = { label: string; tool: DiagnosisTool; action?: DiagnosisAction; value?: string };
/** One checklist item. `copy` is plain text a customer can paste (a support note), never a command. */
export type DiagnosisStep = { id: string; text: string; copy?: string };
/**
 * `title` / `detail` / step `text` are the English wording. `tk` / `dk` name the dictionary entries (`dx.*`, with `vars` for the
 * placeholders) that carry the same text in other languages; step texts use `dx.<id>.s.<step id>`.
 */
export type Diagnosis = { id: string; severity: DiagnosisSeverity; title: string; detail: string; fix?: DiagnosisFix; steps?: DiagnosisStep[]; tk?: string; dk?: string; vars?: Record<string, string | number> };

const MAX_LINES = 3000;
const MAX_LINE_LENGTH = 2000;
const SEVERITY_ORDER: Record<DiagnosisSeverity, number> = { bad: 0, warn: 1, info: 2 };

/** Class file major version -> the Java release that produced it (52 -> 8, 61 -> 17, 65 -> 21, 69 -> 25). */
export function javaForClassVersion(major: number): number | null {
  if (!Number.isInteger(major) || major < 45 || major > 200) return null;
  return major - 44;
}

/** The smallest Java we offer that is at least `required` (11 -> 17); null when nothing we offer is new enough. */
export function offeredJavaFor(required: number): number | null {
  const fits = (JAVA_VERSIONS as readonly number[]).filter((v) => v >= required);
  return fits.length ? Math.min(...fits) : null;
}

/** Plugin / mod names: short, plain words only. Anything that looks like a path or a sentence is dropped. */
function cleanName(raw: string): string | null {
  const s = raw.trim().replace(/^['"`]+|['"`,;.!]+$/g, "").trim();
  return /^[A-Za-z0-9][A-Za-z0-9_. -]{0,39}$/.test(s) && !/^(which|but|is|and|the|any|version)$/i.test(s) ? s : null;
}

/** Java class names (net/minecraft/Foo or org.bukkit.Foo$Bar): never an absolute or drive path. */
function cleanClass(raw: string): string | null {
  const s = raw.trim().replace(/[;,.]+$/, "");
  return /^[A-Za-z_$][A-Za-z0-9_$]*(?:[./][A-Za-z_$][A-Za-z0-9_$]*)*$/.test(s) && s.length <= 100 ? s : null;
}

const MAX_COPY = 300;

/** A long run that is a name (letters only, or a JVM class path) rather than a secret: a random secret nearly always has a digit, "+" or "=". */
function identifierLike(m: string): boolean {
  return !/[0-9+=]/.test(m) || /^[a-z][a-z0-9_]*(?:\/[A-Za-z0-9_$]+){2,}$/.test(m);
}

/** A log line made safe to paste into a support request: one line, no backticks or control characters, secrets masked. */
export function cleanLine(raw: string): string {
  return raw
    .slice(0, 1000)
    // ANSI colour codes, with or without the ESC byte left in front
    .replace(/\u001b?\[[0-9;]{0,12}m/g, "")
    // lone surrogates, then every control / format / bidi / invisible character (Unicode Cc and Cf, line and paragraph separators)
    .replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (m) => (m.length === 2 ? m : " "))
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ")
    // URI schemes and Windows device prefixes go first so the path rule below sees a plain path
    .replace(/\\\\\?\\/g, " ")
    .replace(/(?:jar:)?file:\/{1,3}(?=[A-Za-z]:[\\/])/gi, " ")
    .replace(/(?:jar:)?file:/gi, " ")
    // links (panel, node or node-agent addresses) are never shown, whatever the scheme
    .replace(/\b(?!(?:jar|file):)[a-z][a-z0-9+.-]{1,10}:\/\/\S{1,300}/gi, "[url]")
    // credentials inside URLs and webhook tokens
    .replace(/\/\/[^\s/@]{1,100}@/g, "//***@")
    .replace(/(?:\/webhooks?\/|hooks\.slack\.com\/services\/)\S*/gi, "/webhooks/***")
    // Windows drive paths may contain spaces (C:\Program Files\x\a.jar): drop everything up to the last backslash
    .replace(/[A-Za-z]:\\(?:[^\\/:*?"<>|]{1,100}\\){1,20}/g, "")
    // host paths (absolute, ~/, ./, ../, C:\, UNC) shrink to the file name (/srv/x/plugins/Foo.jar -> Foo.jar)
    .replace(/(^|[\s'"(=[:!,@;|&<>{}*+?])(?:[A-Za-z]:[\\/]|~[\\/]|(?:\.{1,2}[\\/])+|[\\/]+)(?:[^\s'"()[\]:,;!\\/<>|*?&{}]{1,100}[\\/]){0,20}([^\s'"()[\]:,;!\\/<>|*?&{}]{1,100})/g, "$1$2")
    // well-known token shapes
    .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}|\bsk-[A-Za-z0-9_-]{16,}|\bxox[abprs]-[A-Za-z0-9-]{10,}|\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*|\bAKIA[0-9A-Z]{16}\b|\b[\w-]{23,28}\.[\w-]{6,7}\.[\w-]{27,}/g, "***")
    // key = value / "key": "value" / key: Bearer value (a quoted value is masked whole)
    .replace(/((?:token|password|passwd|pwd|passphrase|secret|api[_-]?key|authorization|credentials?|cookie|session(?:id)?|private[_-]?key)[\w-]{0,40})["']?\s*[=:]\s*(?:"[^"]*"|'[^']*'|(?:(?:Bearer|Basic)\s+)?\S+)/gi, "$1=***")
    .replace(/\b(pass|pw)\s*[=:]\s*(?:"[^"]*"|'[^']*'|\S+)/gi, "$1=***")
    // command-line flags: --password hunter2, --api-key abc
    .replace(/(^|\s)(--?[\w-]{0,40}(?:password|passwd|pwd|token|secret|api-?key)[\w-]{0,40})\s+\S+/gi, "$1$2 ***")
    // long base64 / hex style blobs (keys, certificates)
    .replace(/\b[A-Za-z0-9+/_-]{32,}={0,2}/g, (m) => (identifierLike(m) ? m : "***"))
    .replace(/\b(bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 ***")
    .replace(/\b([Bb]asic)\s+(?=[a-z+/]*[A-Z0-9])[A-Za-z0-9+/]{12,}={0,2}/g, "$1 ***")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "[ip]")
    // IPv6 (needs "::" or all eight groups, so a 12:34:56 timestamp is left alone), with an optional zone like %eth0
    .replace(/(?<![\w:.])\[?(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,5})?|::[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,5})(?:%[A-Za-z0-9]{1,15})?(?:\]|(?![\w:]))/gi, "[ip]")
    // host names with two or more dots and a real-looking suffix (node-3.internal.example.com:3084); Java class names don't end in one
    .replace(/(?<![\w.-])(?:[a-z0-9][a-z0-9-]{0,40}\.){2,6}(?:com|net|org|dev|app|cloud|gg|xyz|info|local|internal|lan|home|corp|qa|uk|fr)\b(?::\d{2,5})?/gi, "[host]")
    // suffixes that are also common in mod package names (a.b.c.io) are only a host when a port follows
    .replace(/(?<![\w.-])(?:[a-z0-9][a-z0-9-]{0,40}\.){2,6}(?:io|me|co|de|sa|ae):\d{2,5}\b/gi, "[host]")
    .replace(/[^\s@]{1,64}@[^\s@]{1,64}\.[^\s@]{1,20}/g, "[email]")
    // nothing a shell or markup could act on survives in a pasted excerpt
    .replace(/[`$;|&<>{}\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "<note> Log: <line>" kept within MAX_COPY characters; the note alone when there is no usable line. */
function supportNote(note: string, line?: string | null): string {
  const base = note.slice(0, MAX_COPY);
  const l = line ? cleanLine(line) : "";
  const room = MAX_COPY - base.length - " Log: ".length;
  return l && room >= 20 ? `${base} Log: ${l.slice(0, room)}` : base;
}

const step = (id: string, text: string, copy?: string): DiagnosisStep => (copy ? { id, text, copy } : { id, text });

/** Shown names (at most `max`) and how many more there are, for the "A, B and 2 more" wording. */
function listVars(names: string[], max: number): { names: string; more: number } {
  return { names: names.slice(0, max).join(", "), more: Math.max(0, names.length - max) };
}

/** Customer ports only: 25600-25699 (TCP) and 19160-19259 (UDP). Anything else is never echoed. */
function customerPort(n: number): boolean {
  return (n >= 25600 && n <= 25699) || (n >= 19160 && n <= 19259);
}

const REGION_FILE = /\br\.(-?\d{1,7})\.(-?\d{1,7})\.mca\b/g;

function nameList(names: string[], max = 5): string {
  const shown = names.slice(0, max).join(", ");
  return names.length > max ? `${shown} and ${names.length - max} more` : shown;
}

function unique(list: string[]): string[] {
  return [...new Set(list)];
}


/** Log levels that mean "just information": a message at one of these is never reported as a problem on its own. */
const RE_QUIET = /\b(?:INFO|DEBUG|TRACE)\]/;
const RE_LOUD = /\b(?:INFO|WARN|ERROR|DEBUG|SEVERE|TRACE|FATAL)\]/;
const quiet = (l: string): boolean => RE_QUIET.test(l);

/** Files that live inside a plugin or mod jar: not something a customer can edit, so never named as "your config file". */
const RE_JAR_DESCRIPTOR = /\b(?:paper-plugin|plugin|bungee)\.yml\b|fabric\.mod\.json|quilt\.mod\.json|mods\.toml|pack\.mcmeta/i;
const RE_CONFIG_FILE = /(?:^|[\s'"([:=])((?:[A-Za-z0-9][A-Za-z0-9_.-]{0,39}\/){0,4}[A-Za-z0-9][A-Za-z0-9_.-]{0,39}\.(?:ya?ml|toml|json5?|properties|conf|cfg|ini))(?![A-Za-z0-9_.-])/gi;

/** A config file name from a log line, as a safe relative path (plugins/Foo/config.yml), or null. Host paths shrink to the bare file name first. */
function configFileIn(raw: string): string | null {
  for (const m of cleanLine(raw).matchAll(RE_CONFIG_FILE)) {
    const f = m[1];
    if (f.includes("..") || RE_JAR_DESCRIPTOR.test(f)) continue;
    return f;
  }
  return null;
}

/** `skip` holds the line numbers another detector already explained (a version mismatch), so one line never makes two findings. */
function missingDependencies(lines: string[], skip: ReadonlySet<number>): { names: string[]; seen: boolean } {
  const names: string[] = [];
  let seen = false;
  const add = (raw: string | undefined) => {
    const n = raw ? cleanName(raw) : null;
    if (n) names.push(n);
  };
  for (const [i, line] of lines.entries()) {
    if (skip.has(i)) continue;
    let m: RegExpMatchArray | null;
    if ((m = line.match(/UnknownDependencyException:\s*([^\s,]+)/))) {
      seen = true;
      add(m[1]);
    }
    if ((m = line.match(/Unknown dependency\s+([A-Za-z0-9_.-]+)/i))) {
      seen = true;
      add(m[1]);
    }
    if ((m = line.match(/(?:Unknown\/missing|Missing) dependency plugins?:\s*\[([^\]]*)\]/i))) {
      seen = true;
      m[1].split(",").forEach(add);
    }
    // Fabric / Quilt: "Mod 'X' requires any version of fabric-api, which is missing!" (the id may be followed by "(id)")
    if ((m = line.match(/requires (?:any version of|version \S+(?: or later)? of|mod)\s+(?:mod\s+)?['"]?([A-Za-z0-9_.-]+)['"]?(?:\s*\([^)]{0,40}\))?,?\s+which is missing/i))) {
      seen = true;
      add(m[1]);
    }
    // Fabric's suggested fix line: "- Install fabric-api, any version." / "- Install sodium, version 0.5 or later."
    if ((m = line.match(/(?:^|\s)-\s*Install\s+(?:mod\s+)?['"]?([A-Za-z0-9_.-]{1,40})['"]?,\s*(?:any|version)\b/i))) {
      seen = true;
      add(m[1]);
    }
    // older Fabric / generic loaders: "Could not find required mod: fabric-api"
    if ((m = line.match(/Could not find required (?:mod|dependency)s?\s{0,3}[:-]?\s{0,3}['"]?([A-Za-z0-9_.-]{1,40})/i))) {
      seen = true;
      add(m[1]);
    }
    // Bukkit plugins that check for their own dependency and disable themselves
    if ((m = line.match(/Disabling(?: plugin)? (?:due to|because of) missing (?:dependency|plugin)\s+['"]?([A-Za-z0-9_.-]{1,40})/i)) || (m = line.match(/Could not (?:find|load) (?:the )?(?:required )?dependency\s+['"]?([A-Za-z0-9_.-]{1,40})/i))) {
      seen = true;
      add(m[1]);
    }
    // NeoForge / Forge: "Mod foo requires bar 1.0 or above" then "Currently, bar is not installed"
    if ((m = line.match(/\bCurrently,?\s+['"]?([A-Za-z0-9_.-]{1,40})['"]?\s+is not installed/i))) {
      seen = true;
      add(m[1]);
    }
    // "X requires Y but Y is not installed"
    if ((m = line.match(/requires\s{1,3}(?:mod\s{1,3}|plugin\s{1,3})?['"]?([A-Za-z0-9_.-]{1,40})['"]?,?\s{1,3}but\s{1,3}.{1,80}?\s{1,3}(?:is|are) not installed/i))) {
      seen = true;
      add(m[1]);
    }
    // Forge: "Mod ID: 'x', Requested by: 'y', Expected range: '[1,)', Actual version: '[MISSING]'"
    if ((m = line.match(/Mod ID:\s{0,3}'([^']{1,60})'.{0,200}?Actual version:\s{0,3}'\[MISSING\]'/i))) {
      seen = true;
      add(m[1]);
    }
    if (/Missing (?:or unsupported )?(?:mods?|mandatory dependencies)\b/i.test(line)) {
      seen = true;
      // names only when they follow a colon on the same line; a bare header just flags the problem
      const list = line.match(/Missing (?:or unsupported )?(?:mods?|mandatory dependencies)\s*:\s*(.+)$/i);
      if (list) list[1].split(/[,;]/).forEach(add);
    }
  }
  return { names: unique(names), seen };
}

type VersionMismatch = { names: string[]; version: string | null; line: string | null; claimed: Set<number> };

const RE_LOAD_JAR = /Could not load\s+['"]?(?:[^'"\s]{0,200}[/\\])?plugins[/\\]([A-Za-z0-9][A-Za-z0-9_. -]{0,59}?)\.jar/i;
const RE_API_VERSION = /Unsupported API version\s+v?([0-9][0-9A-Za-z._-]{0,23})/i;
const RE_PLUGIN_REQUIRES = /This plugin requires (?:Minecraft|Server|Spigot|Paper|Bukkit|Purpur|Folia)(?: version)?\s+v?([0-9][0-9A-Za-z._-]{0,23})/i;
const RE_NOT_COMPATIBLE = /is not compatible with this (?:server|minecraft) version/i;
const RE_API_TOO_NEW = /api-version.{0,40}(?:too new|newer than|higher than|not supported)|(?:too new|newer than).{0,40}api-version/i;
const RE_FABRIC_MC = /requires version\s{1,3}[[(]?([0-9][0-9A-Za-z._-]{0,23})\S{0,30}(?:\s+or\s+(?:later|newer|above))?\s+of\s+(minecraft|fabricloader|fabric-loader|quiltloader|quilt_loader)\b/i;
const RE_FORGE_MC = /Mod\s{1,3}['"]?([A-Za-z0-9_.-]{1,40})['"]?\s{1,3}requires\s{1,3}(minecraft|forge|neoforge)\s{1,3}(?:version\s{1,3})?[[(]?([0-9][0-9A-Za-z._-]{0,23})/i;
const RE_FORGE_HEADER = /Missing or unsupported mandatory dependencies/i;

/** A plugin or mod built for a different Minecraft version than the server runs (Paper/Spigot, Fabric/Quilt, Forge/NeoForge). */
function versionMismatch(text: string[]): VersionMismatch | null {
  const names: string[] = [];
  const claimed = new Set<number>();
  let version = null as string | null;
  let line = null as string | null;
  const take = (i: number, name: string | null | undefined, ver: string | null | undefined, shown?: string | null) => {
    claimed.add(i);
    const n = name ? cleanName(name) : null;
    if (n) names.push(n);
    const v = ver?.replace(/[._-]+$/, "");
    if (!version && v) version = v;
    if (!line) line = shown ?? text[i];
  };
  const loadName = (i: number): { name: string; line: string } | null => {
    for (let j = i; j >= Math.max(0, i - 4); j--) {
      const m = text[j].match(RE_LOAD_JAR);
      if (m) return { name: m[1], line: text[j] };
    }
    const next = i + 1 < text.length ? text[i + 1].match(RE_LOAD_JAR) : null;
    return next ? { name: next[1], line: text[i + 1] } : null;
  };
  text.forEach((l, i) => {
    let m: RegExpMatchArray | null;
    if ((m = l.match(RE_API_VERSION)) || (m = l.match(RE_PLUGIN_REQUIRES))) {
      const load = loadName(i);
      const prefix = l.match(/\[([A-Za-z0-9_.-]{1,40})\]\s+This plugin requires/i);
      take(i, load?.name ?? prefix?.[1], m[1], load?.line ?? l);
    } else if (RE_NOT_COMPATIBLE.test(l)) {
      take(i, l.match(/Plugin\s+([A-Za-z0-9_.-]{1,40})(?:\s+v?\S{1,30})?\s+is not compatible/i)?.[1] ?? loadName(i)?.name, null);
    } else if (RE_API_TOO_NEW.test(l)) {
      const load = loadName(i);
      take(i, load?.name, null, load?.line ?? l);
    } else if ((m = l.match(RE_FABRIC_MC))) {
      take(i, l.match(/Mod\s+'([^']{1,40})'/)?.[1], m[2].toLowerCase() === "minecraft" ? m[1] : null); // a loader version is not a Minecraft version
    } else if ((m = l.match(RE_FORGE_MC))) {
      take(i, m[1], m[2].toLowerCase() === "minecraft" ? m[3] : null);
    } else if (/Mod ID:\s*'(?:minecraft|forge|neoforge)'/i.test(l) && /Actual version:/i.test(l) && !/\[MISSING\]/i.test(l)) {
      take(i, l.match(/Requested by:\s*'([^']{1,40})'/i)?.[1], /Mod ID:\s*'minecraft'/i.test(l) ? l.match(/Expected range:\s*'[[(]?([0-9][0-9A-Za-z._-]{0,23})/i)?.[1] : null);
    }
  });
  if (!claimed.size) return null;
  // the Forge header over those lines is part of the same problem, unless something there is really missing
  text.forEach((l, i) => {
    if (!RE_FORGE_HEADER.test(l)) return;
    const below = text.slice(i + 1, i + 9);
    if ([...claimed].some((c) => c > i && c <= i + 8) && !below.some((b) => /\[MISSING\]/i.test(b))) claimed.add(i);
  });
  return { names: unique(names), version, line, claimed };
}

/** Region files (r.X.Z.mca) and chunk read errors: a damaged part of the world, separate from level.dat. */
function corruptChunks(text: string[]): { files: string[]; hard: boolean; line: string | null } | null {
  const files: string[] = [];
  let hard = false;
  let hit = false;
  let line = null as string | null;
  let lastRegion = -100;
  text.forEach((l, i) => {
    for (const m of l.matchAll(REGION_FILE)) {
      files.push(m[0]);
      lastRegion = i;
    }
    const wrongLocation = /Chunk file at .{1,40} is in the wrong location/i.test(l);
    const soft = wrongLocation;
    const strong =
      /Failed to (?:load|read|fetch) chunks?(?=\s*[[(:]|\s+-?\d+(?=[\s,\])]|$)|\s*$|\s+at\s+[[(\-\d])|Error loading chunks?(?=\s*[[(:]|\s+-?\d+(?=[\s,\])]|$)|\s*$|\s+at\s+[[(\-\d])|Couldn't load chunks?(?=\s*[[(:]|\s+-?\d+(?=[\s,\])]|$)|\s*$|\s+at\s+[[(\-\d])|Exception reading region file|RegionFile.{0,80}corrupt|Region file.{0,80}(?:corrupt|truncated|invalid)|\bchunk\b[^?]{0,40}\bcorrupt(?:ed)?\b(?!\?)/i.test(l) && !/\b(?:not|no)\s+corrupt/i.test(l) ||
      (/java\.util\.zip\.ZipException/.test(l) && i - lastRegion <= 4 && lastRegion >= 0);
    if (strong || soft) {
      hit = true;
      if (strong) hard = true;
      line ??= l;
    }
  });
  return hit ? { files: unique(files), hard, line } : null;
}

/** The customer-range port a bind failure mentions (on its own line or right next to it), or null. */
function bindPort(text: string[], isBind: (l: string) => boolean, trigger: string[] = text): number | null {
  const re = /(?::|\bport\s+)(\d{4,5})\b/gi;
  const ports = (l: string) => [...l.matchAll(re)].map((m) => Number(m[1])).filter(customerPort);
  for (const [i, l] of text.entries()) {
    if (!isBind(trigger[i])) continue;
    for (let j = Math.max(0, i - 3); j <= Math.min(text.length - 1, i + 1); j++) {
      const p = ports(text[j])[0];
      if (p) return p;
    }
  }
  return null;
}

const RE_JAVA_REQ_A = /\b(?:requires?|needs?|required)(?:\s+(?:at\s+least|running\s+(?:the\s+server\s+)?with|a\s+minimum\s+of)){0,2}\s+Java(?:\s+(?:version|runtime|JRE|JDK))?\s+v?(\d{1,2})\b/i;
const RE_JAVA_REQ_B = /\bJava\s+v?(\d{1,2})(?:\.\d{1,3}){0,2}\+?\s+(?:or\s+(?:newer|higher|above|later|greater)|and\s+(?:above|newer))\b.{0,40}?\b(?:required|needed|necessary)\b/i;

/** The Java release a log line says is required in words ("requires Java 21", "Java 17 or newer is required"), or 0. */
function javaRequirement(line: string): number {
  const n = Number((line.match(RE_JAVA_REQ_A) ?? line.match(RE_JAVA_REQ_B))?.[1] ?? 0);
  return n >= 8 && n <= 40 ? n : 0;
}

const RE_KILLED_BARE = /^\s*(?:\[[^\]\n]{1,40}\]\s{0,3}){0,3}Killed\s*$/;
const RE_KILLED_SHELL = /\bline \d{1,5}:\s+\d{1,8}\s+Killed\b/;
const RE_OOM_KILL = /Out of memory: Kill(?:ed)? process \d{1,8}|\boom[-_]kill|OOMKilled(?!\W{0,3}false)|\bkilled (?:because|due to|by) .{0,40}\b(?:out of memory|OOM|memory limit)/i;
const RE_EXIT_137 = /\bexit(?:ed)?(?:\s+(?:with|status|code)){0,3}\W{0,3}137\b/i;

const RE_CNFE = /java\.lang\.ClassNotFoundException:\s*([^\s:]{1,160})/;
const RE_LOAD_FAILED = /Could not (?:load|enable|pass event)|Error occurred while enabling|Error enabling|Failed to (?:load|enable)|Unable to (?:load|enable)|Exception in thread|Encountered an unexpected exception|Failed loading|Error loading/i;
const RE_LIBRARY_CLASS = /^(?:kotlin|kotlinx|scala|groovy|org\.(?:apache|jetbrains|yaml|slf4j|sqlite|mariadb|postgresql|xerial|hibernate|json|jooq|checkerframework|intellij|spongepowered\.configurate|objectweb\.asm)|com\.(?:google|zaxxer|mysql|mongodb|fasterxml|squareup|h2database|j256)|net\.(?:kyori|md_5)|io\.(?:netty|papermc\.lib)|me\.lucko|javax|jakarta)\./;
const RE_MOD_HINT = /\bmods[\\/][A-Za-z0-9]|Mod ID:|net\.fabricmc|net\.minecraftforge|net\.neoforged|cpw\.mods|org\.quiltmc|\bfabric(?:loader)?\b|\bneoforge\b/i;
const RE_PLUGIN_HINT = /\bplugins[\\/][A-Za-z0-9]|Error occurred while enabling|org\.bukkit\.plugin|\[Server thread\/[A-Z]+\]: \[[A-Za-z0-9_.-]{1,40}\]/;

/**
 * Config errors are read from real server output only: a line at INFO / DEBUG (which includes a `say` broadcast echoed as "[Server] ..." and
 * player chat) is skipped, while the unleveled stack-trace lines of a real error are read. A shell-wrapper "Killed" has no "[Server]" prefix, so it still counts.
 */
const RE_YAML = /YAMLException|InvalidConfigurationException|while parsing a (?:block|flow) (?:mapping|sequence)|while scanning (?:a|an|for)\b|found character\b.{0,16}?\bthat cannot start any token|mapping values are not allowed here|could not find expected ':'|found unexpected end of stream|found undefined alias|found a tab character|expected <block end>|Cannot load\b.{0,120}\.ya?ml|Could not load\b.{0,120}\.ya?ml/i;
const RE_TOML = /TomlParseError|TomlException|ParsingException: Not enough data|nightconfig.{0,40}Exception|Failed to (?:load|parse|read) (?:the )?(?:mod )?config(?:uration)?(?: file)?\b|Could not (?:load|parse) (?:the )?config(?:uration)?\b.{0,80}\.toml|Failed to (?:load|parse) .{0,80}\.toml/i;
const RE_JSON = /JsonSyntaxException|MalformedJsonException|JsonParseException|Expected (?:a )?(?:name|value) at line \d{1,6}|Unexpected character \(.{1,10}\) at line \d{1,6}|Failed to (?:load|parse) .{0,80}\.json5?\b|Could not (?:load|parse) .{0,80}\.json5?\b/i;
const RE_DATAPACK = /Failed to load (?:data ?pack|datapack)|Couldn't parse data file|Parsing error loading (?:recipe|built-in advancement|advancement|loot table)|Failed to (?:parse|read) (?:data ?pack|pack\.mcmeta)|Invalid (?:data ?pack|pack\.mcmeta)|Failed to (?:initialize|reload) data ?packs?/i;
const RE_WORLD_MISSING = /Could not find level|Unable to find (?:the )?(?:world|level)\b|level\.dat (?:is |was )?(?:missing|not found|does not exist)|(?:missing|no|cannot find|can't find|could not find|couldn't find) level\.dat|Level (?:folder|data) (?:not found|is missing)/i;
const RE_PROPS = /Failed to load properties from file|Unknown level type|Invalid level[- ]type|Unknown (?:generator|world preset)\b|Failed to parse\b.{0,60}\b(?:propert|setting|server\.properties|level-type|server-port)|Invalid (?:value for )?(?:property|setting) ['"]?[\w.-]{1,40}|server-port.{0,60}\b(?:invalid|must be|out of range|not a number)|\b(?:invalid|bad|illegal) server-port/i;
const RE_PROPS_CONTEXT = /DedicatedServerProperties|PropertyManager|server\.properties|getIntProperty|Settings/;
const RE_PROP_KEY = /\b(level-type|server-port|query\.port|rcon\.port|difficulty|gamemode|max-players|view-distance|simulation-distance|level-name|level-seed|generator-settings|max-world-size|spawn-protection|network-compression-threshold|op-permission-level|function-permission-level|max-tick-time)\b/;
const RE_START_FAILED = /Failed to start the minecraft server|Failed to start server|Server failed to start|Failed to initialize server/i;
const PORT_KEYS = new Set(["server-port", "query.port", "rcon.port"]);

type ConfigHit = { format: "yaml" | "toml" | "json"; file: string | null; line: string };

/** Syntax errors in a plugin / mod / server config file, with the file name when one is named close by. Describes one finding (the first). */
function configProblem(text: string[]): ConfigHit | null {
  let first: { format: ConfigHit["format"]; line: string } | null = null;
  let file: string | null = null;
  // each line is cleaned at most once, only when a hit is near it, and only a handful of hits are examined
  const memo = new Map<number, string | null>();
  const fileAt = (j: number): string | null => {
    if (j < 0 || j >= text.length) return null;
    if (!memo.has(j)) memo.set(j, text[j] ? configFileIn(text[j].slice(0, 400)) : null);
    return memo.get(j) ?? null;
  };
  let hits = 0;
  for (const [i, l] of text.entries()) {
    if (quiet(l)) continue;
    const format = RE_YAML.test(l) ? "yaml" : RE_TOML.test(l) ? "toml" : RE_JSON.test(l) ? "json" : null;
    if (!format || RE_JAR_DESCRIPTOR.test(l)) continue;
    const around = text.slice(Math.max(0, i - 3), i + 1);
    // a broken plugin.yml or a datapack file is not a config the customer edits
    if (around.some((a) => RE_LOAD_JAR.test(a) || /InvalidDescriptionException|InvalidPluginException/.test(a) || (format === "json" && RE_DATAPACK.test(a)))) continue;
    first ??= { format, line: l };
    if (!file) for (const j of [i, i - 1, i - 2, i - 3, i + 1, i + 2, i + 3]) if ((file = fileAt(j))) break;
    if (file || ++hits >= 12) break;
  }
  if (!first) return null;
  // the file's own extension is the best hint for its format ("Failed to load config" is worded the same for all three)
  const ext = file?.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
  const format = ext === "json" || ext === "json5" ? "json" : ext === "toml" ? "toml" : ext === "yml" || ext === "yaml" ? "yaml" : first.format;
  return { format, file, line: first.line };
}

type ClassMissing = { classes: string[]; kind: "plugin" | "mod" | "library"; line: string };

/** ClassNotFoundException that sits next to a failed plugin / mod load (a stray one on its own is usually harmless and is ignored). */
function classNotFound(text: string[]): ClassMissing | null {
  const classes: string[] = [];
  let line: string | null = null;
  let lib = false;
  let mod = false;
  let plugin = false;
  let seen = 0;
  for (const [i, l] of text.entries()) {
    const m = l.match(RE_CNFE);
    if (!m || quiet(l) || ++seen > 60) continue;
    const c = cleanClass(m[1]);
    const near = text.slice(Math.max(0, i - 30), i + 4);
    // a NoClassDefFoundError just above is the same stack and already has its own finding
    if (!c || near.slice(0, 31).some((n) => /NoClassDefFoundError/.test(n)) || !near.some((n) => RE_LOAD_FAILED.test(n) && !quiet(n))) continue;
    classes.push(c);
    line ??= l;
    lib ||= RE_LIBRARY_CLASS.test(c);
    mod ||= near.some((n) => RE_MOD_HINT.test(n));
    plugin ||= near.some((n) => RE_PLUGIN_HINT.test(n));
  }
  return line ? { classes: unique(classes), kind: lib ? "library" : mod && !plugin ? "mod" : "plugin", line } : null;
}

/** A safe property name next to a settings error (never a value), or null. */
function propertyKey(text: string[], i: number): string | null {
  for (const j of [i, i - 1, i + 1, i - 2, i + 2]) {
    const k = text[j]?.match(RE_PROP_KEY)?.[1];
    if (k) return k;
  }
  return null;
}

/**
 * Reads console text and returns what is wrong, worst first. Each finding appears once (same id = one entry).
 * Looks at the newest 3000 lines.
 */
export function diagnoseLog(lines: string[]): Diagnosis[] {
  // long whitespace runs carry no meaning and are what makes lazy patterns slow, so they are squeezed before any matching
  // player text (chat, commands, kick reasons, say echoes, death messages) is blanked once here, so no detector can read it
  const text = lines.slice(-MAX_LINES).map((l) => {
    const t = String(l ?? "").slice(0, MAX_LINE_LENGTH).replace(/\s{4,}/g, "   ");
    return isPlayerText(t) ? "" : t;
  });
  const out: Diagnosis[] = [];
  // keyword detectors skip INFO-level lines (a player can make those say anything) unless they are the server's own known sentence
  const weak = text.map(trustedLine);

  if (detectOom(text)) {
    const oomLine = text.find((l) => detectOom([l]));
    out.push({
      id: "oom",
      severity: "bad",
      title: "The server ran out of memory",
      detail: "Java ran out of RAM (OutOfMemoryError), so the server had to stop. Usually too many players, loaded chunks or heavy plugins for the memory you have. Lowering view-distance, removing plugins you don't use, or adding RAM fixes it.",
      fix: { label: "Add more RAM", tool: "billing", action: "openBilling" },
      tk: "dx.oom.t",
      dk: "dx.oom.d",
      steps: [
        step("view", "Lower view-distance in server.properties (try 8) and restart"),
        step("plugins", "Remove plugins you don't use in Plugins & Mods"),
        step("billing", "Open Billing to compare RAM sizes (RAM changes are billed, nothing is applied for you)"),
        step("report", "If it keeps happening, copy this note for support", supportNote("Server ran out of memory (OutOfMemoryError).", oomLine)),
      ],
    });
  }

  // Killed by the system (shell "Killed", kernel OOM killer, Docker OOMKilled) or force-stopped with exit code 137
  if (!out.some((d) => d.id === "oom")) {
    let killed: string | undefined;
    let exit137: string | undefined;
    for (const line of text) {
      // weak, easy-to-type signals count only on runtime / kernel / wrapper shaped lines or ERROR-level server lines
      if (!isRuntimeLine(line)) continue;
      if (RE_OOM_KILL.test(line) || RE_KILLED_SHELL.test(line) || (RE_KILLED_BARE.test(line) && !RE_LOUD.test(line))) killed ??= line;
      else if (RE_EXIT_137.test(line)) exit137 ??= line;
    }
    if (killed || exit137) {
      out.push({
        id: "oom-killed",
        severity: killed ? "bad" : "warn",
        title: "The server was killed, most likely for using too much memory",
        detail: killed
          ? "The system stopped the server because it used more memory than it is allowed. Lowering view-distance, removing plugins you don't use, or adding RAM fixes it."
          : "The server ended with exit code 137, which means it was force-stopped. If you did not press Kill yourself, it most likely used more memory than it is allowed. Lowering view-distance, removing plugins you don't use, or adding RAM fixes it.",
        fix: { label: "Add more RAM", tool: "billing", action: "openBilling" },
        tk: "dx.oom-killed.t",
        dk: killed ? "dx.oom-killed.d" : "dx.oom-killed.d137",
        steps: [
          step("view", "Lower view-distance in server.properties (try 8) and restart"),
          step("plugins", "Remove plugins you don't use in Plugins & Mods"),
          step("flags", "Make sure no custom Java memory setting (-Xmx) is higher than your plan's RAM, or set the Java runtime back to Automatic"),
          step("billing", "Open Billing to compare RAM sizes (RAM changes are billed, nothing is applied for you)"),
          step("report", "If it keeps happening, copy this note for support", supportNote("Server was killed, most likely out of memory (exit code 137).", killed ?? exit137)),
        ],
      });
    }
  }

  // Wrong Java: UnsupportedClassVersionError / "Unsupported major.minor version 52.0"
  let javaSeen = false;
  let javaLine: string | undefined;
  let requiredClass = 0;
  let requiredText = 0;
  for (const line of weak) {
    if (!/UnsupportedClassVersionError|Unsupported major\.minor version|compiled by a more recent version of the Java Runtime/i.test(line)) {
      // "requires Java 21" in words: only when the line is not plain information
      const n = quiet(line) ? 0 : javaRequirement(line);
      if (n) {
        javaSeen = true;
        javaLine ??= line;
        requiredText = Math.max(requiredText, n);
      }
      continue;
    }
    javaSeen = true;
    javaLine ??= line;
    const m = line.match(/class file version (\d+)(?:\.\d+)?/i) ?? line.match(/Unsupported major\.minor version (\d+)/i);
    if (m) requiredClass = Math.max(requiredClass, Number(m[1]));
  }
  if (javaSeen) {
    const required = Math.max(javaForClassVersion(requiredClass) ?? 0, requiredText) || null;
    const offered = required ? offeredJavaFor(required) : null;
    const javaDetail = (kind: "same" | "near" | "none" | "unknown", d: string) => ({ dk: `dx.java-version.d.${kind}`, detail: d });
    const d =
      required && offered
        ? javaDetail(offered === required ? "same" : "near", `A plugin, mod or the server itself was built for Java ${required}, but the server is running an older Java. Switch the Java runtime to ${offered === required ? `Java ${offered}` : `Java ${offered} (the closest we offer)`} and restart.`)
        : required
          ? javaDetail("none", `A plugin, mod or the server itself was built for Java ${required}, but the server is running an older Java. Java ${required} is newer than the versions we offer, use an older build of that plugin or mod.`)
          : javaDetail("unknown", "Something in the server was built for a newer Java than the one running. Pick a newer Java runtime (or Automatic) and restart.");
    out.push({
      id: "java-version",
      severity: "bad",
      title: required ? `This server needs Java ${required} or newer` : "The server is running on the wrong Java version",
      detail: d.detail,
      fix: offered || !required ? { label: offered ? `Switch to Java ${offered}` : "Open Java Runtime", tool: "java", action: "setJava", ...(offered ? { value: String(offered) } : {}) } : undefined,
      tk: required ? "dx.java-version.t" : "dx.java-version.tu",
      dk: d.dk,
      vars: { required: required ?? 0, offered: offered ?? 0 },
      steps: [
        offered ? step("java", "Switch the Java runtime to the version on the button above") : step("javaPick", "Open Java Runtime and pick a newer Java (or Automatic)"),
        step("restart", "Restart the server"),
        step("older", "If no Java is new enough, install an older build of that plugin or mod in Plugins & Mods"),
        step("report", "Still failing? Copy this note for support", supportNote("Wrong Java version for this server.", javaLine)),
      ],
    });
  }

  const isBind = (l: string) => /Address already in use|FAILED TO BIND TO PORT|Perhaps a server is already running on that port|java\.net\.BindException/i.test(l);
  if (weak.some(isBind)) {
    const port = bindPort(text, isBind, weak);
    out.push({
      id: "port-in-use",
      severity: "bad",
      title: "The server could not open its port",
      detail: `Something is already using this server's port${port ? ` (${port})` : ""}, often a previous run that has not fully shut down yet. Stop the server, wait a few seconds and start it again. If it keeps happening, open a support ticket. The port is assigned to you and can't be changed here.`,
      tk: "dx.port-in-use.t",
      dk: port ? "dx.port-in-use.dp" : "dx.port-in-use.d",
      vars: port ? { port } : undefined,
      steps: [
        step("stop", "Stop the server and wait about 10 seconds"),
        step("start", "Start it again"),
        step("support", "Still the same? Copy this note and open a support ticket", `Please restart my server: ${port ? `port ${port}` : "the port"} is already in use.`),
      ],
    });
  }

  if (weak.some((l) => /agree to the EULA|Failed to (?:load|save) eula\.txt|eula=false/i.test(l))) {
    out.push({
      id: "eula",
      severity: "bad",
      title: "The Minecraft EULA has not been accepted",
      detail: "Minecraft servers only start after you accept Mojang's End User License Agreement (https://aka.ms/MinecraftEULA). One click writes eula=true for you, then start the server.",
      fix: { label: "Accept the EULA", tool: "files", action: "acceptEula" },
      tk: "dx.eula.t",
      dk: "dx.eula.d",
      steps: [
        step("accept", "Press Accept the EULA above, or open eula.txt in Files and set eula=true", "eula=true"),
        step("start", "Start the server"),
      ],
    });
  }

  const mismatch = versionMismatch(text);
  const deps = missingDependencies(weak, mismatch?.claimed ?? new Set());
  if (deps.seen) {
    const depLine = text.find((l, i) => !mismatch?.claimed.has(i) && /dependenc|requires|Missing (?:or unsupported )?mods?|Mod ID:/i.test(l));
    const lv = listVars(deps.names, 5);
    const key = !deps.names.length ? "t0" : deps.names.length === 1 ? "t1" : lv.more ? "tm" : "tn";
    out.push({
      id: "missing-dependency",
      severity: "bad",
      title: deps.names.length ? `Missing ${deps.names.length === 1 ? "dependency" : "dependencies"}: ${nameList(deps.names)}` : "A plugin or mod is missing something it depends on",
      detail: "A plugin or mod needs another one that is not installed, so it was skipped or the server stopped. Install the missing one (with the same Minecraft version and loader), then restart.",
      fix: { label: "Open Plugins & Mods", tool: "plugins", action: "openPlugins" },
      tk: `dx.missing-dependency.${key}`,
      dk: "dx.missing-dependency.d",
      vars: deps.names.length ? lv : undefined,
      steps: [
        step("install", "Install the missing plugin or mod in Plugins & Mods (same Minecraft version and loader)"),
        step("restart", "Restart the server"),
        step("report", "Still failing? Copy this note for support", supportNote("A plugin or mod is missing a dependency.", depLine)),
      ],
    });
  }

  if (mismatch) {
    const lv = listVars(mismatch.names, 3);
    const key = !mismatch.names.length ? "t0" : mismatch.names.length === 1 ? "t1" : lv.more ? "tm" : "tn";
    const title = !mismatch.names.length
      ? "A plugin or mod does not match this server's version"
      : mismatch.names.length === 1
        ? `${mismatch.names[0]} does not match this server's version`
        : `${nameList(mismatch.names, 3)} do not match this server's version`;
    const v = mismatch.version;
    out.push({
      id: "plugin-version-mismatch",
      severity: "bad",
      title,
      detail: v
        ? `A plugin or mod was built for Minecraft ${v}, but this server runs a different version, so it was not loaded. Install a build made for your server's version, or switch the server to ${v}, then restart.`
        : "A plugin or mod was built for a different Minecraft version than this server runs, so it was not loaded. Install a build made for your server's version, or switch the server to the version it needs, then restart.",
      fix: { label: "Open Plugins & Mods", tool: "plugins", action: "openPlugins" },
      tk: `dx.plugin-version-mismatch.${key}`,
      dk: v ? "dx.plugin-version-mismatch.dv" : "dx.plugin-version-mismatch.d",
      vars: { ...(mismatch.names.length ? lv : {}), ...(v ? { version: v } : {}) },
      steps: [
        step("update", "Install the build of that plugin or mod made for your server's Minecraft version (Plugins & Mods)"),
        step("version", "Or change the server version in Versions to the one it needs"),
        step("restart", "Restart the server"),
        step("report", "Need help? Copy the error for support", supportNote("A plugin or mod does not match my server version.", mismatch.line)),
      ],
    });
  }

  const classes: string[] = [];
  let classLine: string | undefined;
  for (const line of text) {
    const m = line.match(/java\.lang\.NoClassDefFoundError:\s*(\S+)/);
    const c = m ? cleanClass(m[1]) : null;
    if (c) classes.push(c);
    if (m) classLine ??= line;
  }
  if (text.some((l) => /java\.lang\.NoClassDefFoundError/.test(l))) {
    const names = unique(classes);
    const lv = listVars(names, 3);
    out.push({
      id: "no-class-def",
      severity: "bad",
      title: "A plugin or mod is missing part of its code",
      detail: `A plugin or mod tried to use code that is not there${names.length ? ` (${nameList(names, 3)})` : ""}. It is usually built for a different Minecraft version or loader, or a library it needs is missing. Update it, install what it needs, or remove it.`,
      fix: { label: "Open Plugins & Mods", tool: "plugins", action: "openPlugins" },
      tk: "dx.no-class-def.t",
      dk: !names.length ? "dx.no-class-def.d" : lv.more ? "dx.no-class-def.dm" : "dx.no-class-def.dn",
      vars: names.length ? lv : undefined,
      steps: [
        step("update", "Update the plugin or mod that failed, in Plugins & Mods"),
        step("deps", "Install any library or dependency it needs"),
        step("remove", "If it still fails, remove it and restart"),
        step("report", "Need help? Copy the error for support", supportNote("A plugin or mod is missing part of its code (NoClassDefFoundError).", classLine)),
      ],
    });
  }

  // A corrupt world: level.dat named in an error, or a gzip / zlib failure right after it.
  let lastLevelDat = -100;
  let corrupt = false;
  let corruptLine: string | undefined;
  weak.forEach((l, i) => {
    if (RE_WORLD_MISSING.test(l)) return; // a missing world is its own finding, not damage
    if (/level\.dat/i.test(l)) {
      lastLevelDat = i;
      if (/corrupt|failed|exception|could not|cannot|unable|not in gzip|unexpected end|invalid/i.test(l)) {
        corrupt = true;
        corruptLine ??= l;
      }
    } else if (i - lastLevelDat <= 5 && /Not in GZIP format|Unexpected end of (?:ZLIB|GZIP)|EOFException|ZipException/i.test(l)) corrupt = true;
    if (/corrupt(?:ed)? (?:world|level|region)|Failed to (?:load|read) level(?: data)?\b/i.test(l)) {
      corrupt = true;
      corruptLine ??= l;
    }
  });
  if (corrupt) {
    out.push({
      id: "world-corrupt",
      severity: "bad",
      title: "The world data looks damaged",
      detail: "The server could not read the world's level.dat (or the world files). This can happen after a crash or a full disk. Don't delete the world: restore a recent backup instead.",
      fix: { label: "Open Backups", tool: "backups" },
      tk: "dx.world-corrupt.t",
      dk: "dx.world-corrupt.d",
      steps: [
        step("keep", "Don't delete the world folder"),
        step("restore", "Open Backups and restore the most recent good backup"),
        step("report", "Need help? Copy this note for support", supportNote("My world data looks damaged (level.dat). Please help me restore a backup.", corruptLine)),
      ],
    });
  }

  const chunks = corruptChunks(text);
  if (chunks) {
    const file = chunks.files[0];
    out.push({
      id: "corrupt-chunk",
      severity: chunks.hard ? "bad" : "warn",
      title: "Part of the world data is damaged",
      detail: `The server could not read some chunks of the world${file ? ` (region file ${file})` : ""}, usually from a damaged region file after a crash or a full disk. Don't delete the world: restore a recent backup, or ask support to remove just the damaged region file.`,
      fix: { label: "Open Backups", tool: "backups" },
      tk: "dx.corrupt-chunk.t",
      dk: file ? "dx.corrupt-chunk.df" : "dx.corrupt-chunk.d",
      vars: file ? { file } : undefined,
      steps: [
        step("keep", "Don't delete the world folder"),
        step("restore", "Open Backups and restore the most recent good backup"),
        step(
          "support",
          "Or ask support to remove only the damaged region file",
          supportNote(`Corrupt region file${chunks.files.length > 1 ? "s" : ""} ${chunks.files.slice(0, 3).join(", ") || "in my world"}: please restore a backup or remove the damaged region file.`, chunks.line),
        ),
      ],
    });
  }

  const cnf = classNotFound(text);
  if (cnf) {
    const lv = listVars(cnf.classes, 3);
    out.push({
      id: "class-not-found",
      severity: "bad",
      title: "A plugin or mod could not find code it needs",
      detail:
        cnf.kind === "mod"
          ? `A mod looked for code that is not there (${lv.names}). It is usually built for a different Minecraft version or loader, or another mod it needs is missing. Update it, install what it needs, or remove it.`
          : cnf.kind === "library"
            ? `A plugin looked for a library that is not there (${lv.names}). Install the plugin that provides that library, or use a version of the plugin that includes it, then restart.`
            : `A plugin looked for code that is not there (${lv.names}). It is usually built for a different Minecraft version, or another plugin it needs is missing. Update it, install what it needs, or remove it.`,
      fix: { label: "Open Plugins & Mods", tool: "plugins", action: "openPlugins" },
      tk: "dx.class-not-found.t",
      dk: `dx.class-not-found.d.${cnf.kind}`,
      vars: { names: lv.names },
      steps: [
        step("update", "Update the plugin or mod that failed, in Plugins & Mods"),
        step("deps", "Install any library, plugin or mod it needs"),
        step("remove", "If it still fails, remove it and restart"),
        step("report", "Need help? Copy the error for support", supportNote("A plugin or mod could not find a class it needs (ClassNotFoundException).", cnf.line)),
      ],
    });
  }

  const cfg = configProblem(text);
  if (cfg) {
    out.push({
      id: "config-invalid",
      severity: "bad",
      title: cfg.file ? `${cfg.file} has a mistake in it` : "A config file has a mistake in it",
      detail:
        cfg.format === "yaml"
          ? "A config file could not be read because of a formatting mistake (usually a missing quote or colon, a tab instead of spaces, or wrong indentation). Fix the line the error names, or restore a backup of the file, then restart."
          : cfg.format === "toml"
            ? "A mod config file could not be read because of a formatting mistake (usually a missing quote, bracket or equals sign). Fix the line the error names, or restore a backup of the file, then restart."
            : "A config file could not be read because of a formatting mistake (usually a missing comma, quote or bracket). Fix the line the error names, or restore a backup of the file, then restart.",
      fix: { label: "Open Files", tool: "files", action: "openFiles" },
      tk: cfg.file ? "dx.config-invalid.t1" : "dx.config-invalid.t0",
      dk: `dx.config-invalid.d.${cfg.format}`,
      vars: cfg.file ? { file: cfg.file } : undefined,
      steps: [
        step("open", "Open the file in Files and fix the line the error names", cfg.file ?? undefined),
        step("restore", "Or restore the file from a backup in Backups (never delete your world)"),
        step("restart", "Restart the server"),
        step("report", "Need help? Copy the error for support", supportNote("A config file could not be read (formatting error).", cfg.line)),
      ],
    });
  }

  // server.properties values the server rejected
  const propHit = text.findIndex((l) => !quiet(l) && RE_PROPS.test(l));
  let propLine: string | undefined;
  let prop: string | null = null;
  if (propHit >= 0) {
    propLine = text[propHit];
    prop = propertyKey(text, propHit);
  } else {
    const nf = text.findIndex((l, i) => /NumberFormatException: For input string/.test(l) && text.slice(Math.max(0, i - 8), i).some((b) => RE_PROPS_CONTEXT.test(b)));
    if (nf >= 0) {
      propLine = text[nf];
      prop = propertyKey(text, nf);
    }
  }
  if (propLine) {
    const portKey = !!prop && PORT_KEYS.has(prop);
    out.push({
      id: "server-properties-invalid",
      severity: "bad",
      title: prop ? `The ${prop} setting is not valid` : "A server.properties value is not valid",
      detail: portKey
        ? "The server rejected a port setting. Ports are assigned to you and can't be changed here, so please open a support ticket and mention that the port setting is invalid."
        : "The server rejected a value in server.properties, so it could not start with these settings. Open Server Properties, set the value the error names back to a normal one (for level-type use minecraft:normal), save and restart.",
      fix: portKey ? undefined : { label: "Open Server Properties", tool: "properties", action: "openProperties" },
      tk: prop ? "dx.server-properties-invalid.t1" : "dx.server-properties-invalid.t0",
      dk: portKey ? "dx.server-properties-invalid.dport" : "dx.server-properties-invalid.d",
      vars: prop ? { property: prop } : undefined,
      steps: portKey
        ? [step("report", "Still failing? Copy this note for support", supportNote("A port setting in server.properties is invalid. Please check my server's port."))]
        : [
            step("open", "Open Server Properties and fix the value the error names"),
            step("restart", "Save and restart the server"),
            step("report", "Still failing? Copy this note for support", supportNote("A server.properties value is not valid.", propLine)),
          ],
    });
  }

  const dpIdx = text.findIndex((l) => !quiet(l) && RE_DATAPACK.test(l));
  if (dpIdx >= 0) {
    const near = text.slice(Math.max(0, dpIdx - 2), dpIdx + 3);
    const nm = near.map((l) => l.match(/\bfile\/([A-Za-z0-9][A-Za-z0-9_. -]{0,39}?)(?=['"\s,:\]]|$)/)?.[1] ?? l.match(/data file\s+([a-z0-9_.-]{1,40}):/)?.[1]).find((v) => v);
    const pack = nm ? cleanName(nm) : null;
    out.push({
      id: "datapack-failed",
      severity: "bad",
      title: pack ? `The datapack ${pack} could not be loaded` : "A datapack could not be loaded",
      detail: "A datapack is broken or was made for a different Minecraft version, so the server could not load it. Remove it (or install the version made for your server), then restart. Your world is not affected.",
      fix: { label: "Open Files", tool: "files", action: "openFiles" },
      tk: pack ? "dx.datapack-failed.t1" : "dx.datapack-failed.t0",
      dk: "dx.datapack-failed.d",
      vars: pack ? { name: pack } : undefined,
      steps: [
        step("remove", "In Files, open your world folder, then datapacks, and move the broken pack out (download a copy first)"),
        step("version", "Check the pack was made for your Minecraft version before adding it back"),
        step("report", "Need help? Copy the error for support", supportNote("A datapack could not be loaded.", text[dpIdx])),
      ],
    });
  }

  const wmIdx = weak.findIndex((l) => !quiet(l) && RE_WORLD_MISSING.test(l));
  if (wmIdx >= 0) {
    out.push({
      id: "world-missing",
      severity: "bad",
      title: "The server could not find its world",
      detail: "The world files (level.dat) were not found where the server looked. Check that level-name in Server Properties matches your world folder exactly, or restore a backup. Don't delete anything: with an empty folder the server would create a brand-new world.",
      fix: { label: "Open Server Properties", tool: "properties", action: "openProperties" },
      tk: "dx.world-missing.t",
      dk: "dx.world-missing.d",
      steps: [
        step("name", "Open Server Properties and check level-name matches your world folder exactly"),
        step("restore", "Or open Backups and restore the most recent good backup"),
        step("report", "Need help? Copy this note for support", supportNote("The server could not find my world (level.dat).", text[wmIdx])),
      ],
    });
  }

  // a startup failure with no known cause above: point at the first real error
  const failIdx = out.some((d) => d.severity === "bad") ? -1 : text.findIndex((l) => !quiet(l) && RE_START_FAILED.test(l));
  if (failIdx >= 0) {
    out.push({
      id: "startup-failed",
      severity: "warn",
      title: "The server failed to start",
      detail: "The server stopped while starting up. The real cause is the first red error line above this message in the console, it names the plugin, mod or setting that failed.",
      tk: "dx.startup-failed.t",
      dk: "dx.startup-failed.d",
      steps: [
        step("scroll", "Scroll up in the console to the first red error line before this message"),
        step("errors", "Or press the Errors filter in the console to see only the problems"),
        step("report", "Can't find it? Copy this note for support", supportNote("The server failed to start and I can't find the cause.", text[failIdx])),
      ],
    });
  }

  let lag = 0;
  let worstMs = 0;
  for (const line of text) {
    if (!/Can't keep up! Is the server overloaded\?/i.test(line)) continue;
    lag += 1;
    const ms = line.match(/Running (\d+)\s*ms/i);
    if (ms) worstMs = Math.max(worstMs, Number(ms[1]));
  }
  if (lag > 0) {
    const ms = worstMs.toLocaleString("en-US");
    out.push({
      id: "tick-lag",
      severity: lag >= 20 ? "bad" : lag >= 3 ? "warn" : "info",
      title: lag === 1 ? "The server fell behind once" : `The server fell behind ${lag} times`,
      detail: `"Can't keep up!" means a tick took longer than 50 ms, so players feel lag${worstMs ? ` (worst: ${ms} ms behind)` : ""}. ${lag < 3 ? "A couple of these while starting up is normal." : "Lower view-distance, pre-generate the world, or remove heavy plugins."}`,
      fix: lag >= 3 ? { label: "Open Lag Profiler", tool: "profiler" } : undefined,
      tk: lag === 1 ? "dx.tick-lag.t1" : "dx.tick-lag.tn",
      dk: `dx.tick-lag.d${worstMs ? 1 : 0}${lag < 3 ? 1 : 0}`,
      vars: { n: lag, ms },
      steps: [
        step("view", "Lower view-distance in server.properties and restart"),
        step("profile", "Open Lag Profiler to see which plugin is heaviest"),
        step("remove", "Remove or replace heavy plugins"),
      ],
    });
  }

  const seen = new Set<string>();
  return out
    .filter((d) => (seen.has(d.id) ? false : (seen.add(d.id), true)))
    .map((d, i) => ({ d, i }))
    .sort((a, b) => SEVERITY_ORDER[a.d.severity] - SEVERITY_ORDER[b.d.severity] || a.i - b.i)
    .map(({ d }) => d);
}
