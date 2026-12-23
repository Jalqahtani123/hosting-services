import { detectOom } from "./crash-diagnosis";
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
function cleanLine(raw: string): string {
  return raw
    // lone surrogates, then every control / format / bidi / invisible character (Unicode Cc and Cf, line and paragraph separators)
    .replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (m) => (m.length === 2 ? m : " "))
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ")
    // URI schemes and Windows device prefixes go first so the path rule below sees a plain path
    .replace(/\\\\\?\\/g, " ")
    .replace(/(?:jar:)?file:\/{1,3}(?=[A-Za-z]:[\\/])/gi, " ")
    .replace(/(?:jar:)?file:/gi, " ")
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
    // Fabric: "Mod 'X' requires any version of fabric-api, which is missing!"
    if ((m = line.match(/requires (?:any version of|version \S+(?: or later)? of|mod)\s+['"]?([A-Za-z0-9_.-]+)['"]?,?\s+which is missing/i))) {
      seen = true;
      add(m[1]);
    }
    // "X requires Y but Y is not installed"
    if ((m = line.match(/requires\s+(?:mod\s+|plugin\s+)?['"]?([A-Za-z0-9_. -]{1,40}?)['"]?,?\s+but\s+.{1,80}?\s+(?:is|are) not installed/i))) {
      seen = true;
      add(m[1]);
    }
    // Forge: "Mod ID: 'x', Requested by: 'y', Expected range: '[1,)', Actual version: '[MISSING]'"
    if ((m = line.match(/Mod ID:\s*'([^']+)'.*Actual version:\s*'\[MISSING\]'/i))) {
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
function bindPort(text: string[], isBind: (l: string) => boolean): number | null {
  const re = /(?::|\bport\s+)(\d{4,5})\b/gi;
  const ports = (l: string) => [...l.matchAll(re)].map((m) => Number(m[1])).filter(customerPort);
  for (const [i, l] of text.entries()) {
    if (!isBind(l)) continue;
    for (let j = Math.max(0, i - 3); j <= Math.min(text.length - 1, i + 1); j++) {
      const p = ports(text[j])[0];
      if (p) return p;
    }
  }
  return null;
}

/**
 * Reads console text and returns what is wrong, worst first. Each finding appears once (same id = one entry).
 * Looks at the newest 3000 lines.
 */
export function diagnoseLog(lines: string[]): Diagnosis[] {
  const text = lines.slice(-MAX_LINES).map((l) => String(l ?? "").slice(0, MAX_LINE_LENGTH));
  const out: Diagnosis[] = [];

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

  // Wrong Java: UnsupportedClassVersionError / "Unsupported major.minor version 52.0"
  let javaSeen = false;
  let javaLine: string | undefined;
  let requiredClass = 0;
  for (const line of text) {
    if (!/UnsupportedClassVersionError|Unsupported major\.minor version|compiled by a more recent version of the Java Runtime/i.test(line)) continue;
    javaSeen = true;
    javaLine ??= line;
    const m = line.match(/class file version (\d+)(?:\.\d+)?/i) ?? line.match(/Unsupported major\.minor version (\d+)/i);
    if (m) requiredClass = Math.max(requiredClass, Number(m[1]));
  }
  if (javaSeen) {
    const required = javaForClassVersion(requiredClass);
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
  if (text.some(isBind)) {
    const port = bindPort(text, isBind);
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

  if (text.some((l) => /agree to the EULA|Failed to (?:load|save) eula\.txt|eula=false/i.test(l))) {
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
  const deps = missingDependencies(text, mismatch?.claimed ?? new Set());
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
  text.forEach((l, i) => {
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
