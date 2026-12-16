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
export type Diagnosis = { id: string; severity: DiagnosisSeverity; title: string; detail: string; fix?: DiagnosisFix };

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

function nameList(names: string[], max = 5): string {
  const shown = names.slice(0, max).join(", ");
  return names.length > max ? `${shown} and ${names.length - max} more` : shown;
}

function unique(list: string[]): string[] {
  return [...new Set(list)];
}

function missingDependencies(lines: string[]): { names: string[]; seen: boolean } {
  const names: string[] = [];
  let seen = false;
  const add = (raw: string | undefined) => {
    const n = raw ? cleanName(raw) : null;
    if (n) names.push(n);
  };
  for (const line of lines) {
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

/**
 * Reads console text and returns what is wrong, worst first. Each finding appears once (same id = one entry).
 * Looks at the newest 3000 lines.
 */
export function diagnoseLog(lines: string[]): Diagnosis[] {
  const text = lines.slice(-MAX_LINES).map((l) => String(l ?? "").slice(0, MAX_LINE_LENGTH));
  const out: Diagnosis[] = [];

  if (detectOom(text)) {
    out.push({
      id: "oom",
      severity: "bad",
      title: "The server ran out of memory",
      detail: "Java ran out of RAM (OutOfMemoryError), so the server had to stop. Usually too many players, loaded chunks or heavy plugins for the memory you have. Lowering view-distance, removing plugins you don't use, or adding RAM fixes it.",
      fix: { label: "Add more RAM", tool: "billing", action: "openBilling" },
    });
  }

  // Wrong Java: UnsupportedClassVersionError / "Unsupported major.minor version 52.0"
  let javaSeen = false;
  let requiredClass = 0;
  for (const line of text) {
    if (!/UnsupportedClassVersionError|Unsupported major\.minor version|compiled by a more recent version of the Java Runtime/i.test(line)) continue;
    javaSeen = true;
    const m = line.match(/class file version (\d+)(?:\.\d+)?/i) ?? line.match(/Unsupported major\.minor version (\d+)/i);
    if (m) requiredClass = Math.max(requiredClass, Number(m[1]));
  }
  if (javaSeen) {
    const required = javaForClassVersion(requiredClass);
    const offered = required ? offeredJavaFor(required) : null;
    out.push({
      id: "java-version",
      severity: "bad",
      title: required ? `This server needs Java ${required} or newer` : "The server is running on the wrong Java version",
      detail: required
        ? `A plugin, mod or the server itself was built for Java ${required}, but the server is running an older Java. ${offered ? `Switch the Java runtime to ${offered === required ? `Java ${offered}` : `Java ${offered} (the closest we offer)`} and restart.` : `Java ${required} is newer than the versions we offer, use an older build of that plugin or mod.`}`
        : "Something in the server was built for a newer Java than the one running. Pick a newer Java runtime (or Automatic) and restart.",
      fix: offered || !required ? { label: offered ? `Switch to Java ${offered}` : "Open Java Runtime", tool: "java", action: "setJava", ...(offered ? { value: String(offered) } : {}) } : undefined,
    });
  }

  if (text.some((l) => /Address already in use|FAILED TO BIND TO PORT|Perhaps a server is already running on that port|java\.net\.BindException/i.test(l))) {
    out.push({
      id: "port-in-use",
      severity: "bad",
      title: "The server could not open its port",
      detail: "Something is already using this server's port, often a previous run that has not fully shut down yet. Stop the server, wait a few seconds and start it again. If it keeps happening, open a support ticket. The port is assigned to you and can't be changed here.",
    });
  }

  if (text.some((l) => /agree to the EULA|Failed to (?:load|save) eula\.txt|eula=false/i.test(l))) {
    out.push({
      id: "eula",
      severity: "bad",
      title: "The Minecraft EULA has not been accepted",
      detail: "Minecraft servers only start after you accept Mojang's End User License Agreement (https://aka.ms/MinecraftEULA). One click writes eula=true for you, then start the server.",
      fix: { label: "Accept the EULA", tool: "files", action: "acceptEula" },
    });
  }

  const deps = missingDependencies(text);
  if (deps.seen) {
    out.push({
      id: "missing-dependency",
      severity: "bad",
      title: deps.names.length ? `Missing ${deps.names.length === 1 ? "dependency" : "dependencies"}: ${nameList(deps.names)}` : "A plugin or mod is missing something it depends on",
      detail: "A plugin or mod needs another one that is not installed, so it was skipped or the server stopped. Install the missing one (with the same Minecraft version and loader), then restart.",
      fix: { label: "Open Plugins & Mods", tool: "plugins", action: "openPlugins" },
    });
  }

  const classes: string[] = [];
  for (const line of text) {
    const m = line.match(/java\.lang\.NoClassDefFoundError:\s*(\S+)/);
    const c = m ? cleanClass(m[1]) : null;
    if (c) classes.push(c);
  }
  if (text.some((l) => /java\.lang\.NoClassDefFoundError/.test(l))) {
    const names = unique(classes);
    out.push({
      id: "no-class-def",
      severity: "bad",
      title: "A plugin or mod is missing part of its code",
      detail: `A plugin or mod tried to use code that is not there${names.length ? ` (${nameList(names, 3)})` : ""}. It is usually built for a different Minecraft version or loader, or a library it needs is missing. Update it, install what it needs, or remove it.`,
      fix: { label: "Open Plugins & Mods", tool: "plugins", action: "openPlugins" },
    });
  }

  // A corrupt world: level.dat named in an error, or a gzip / zlib failure right after it.
  let lastLevelDat = -100;
  let corrupt = false;
  text.forEach((l, i) => {
    if (/level\.dat/i.test(l)) {
      lastLevelDat = i;
      if (/corrupt|failed|exception|could not|cannot|unable|not in gzip|unexpected end|invalid/i.test(l)) corrupt = true;
    } else if (i - lastLevelDat <= 5 && /Not in GZIP format|Unexpected end of (?:ZLIB|GZIP)|EOFException|ZipException/i.test(l)) corrupt = true;
    if (/corrupt(?:ed)? (?:world|level|region)|Failed to (?:load|read) level(?: data)?\b/i.test(l)) corrupt = true;
  });
  if (corrupt) {
    out.push({
      id: "world-corrupt",
      severity: "bad",
      title: "The world data looks damaged",
      detail: "The server could not read the world's level.dat (or the world files). This can happen after a crash or a full disk. Don't delete the world: restore a recent backup instead.",
      fix: { label: "Open Backups", tool: "backups" },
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
    out.push({
      id: "tick-lag",
      severity: lag >= 20 ? "bad" : lag >= 3 ? "warn" : "info",
      title: lag === 1 ? "The server fell behind once" : `The server fell behind ${lag} times`,
      detail: `"Can't keep up!" means a tick took longer than 50 ms, so players feel lag${worstMs ? ` (worst: ${worstMs.toLocaleString("en-US")} ms behind)` : ""}. ${lag < 3 ? "A couple of these while starting up is normal." : "Lower view-distance, pre-generate the world, or remove heavy plugins."}`,
      fix: lag >= 3 ? { label: "Open Lag Profiler", tool: "profiler" } : undefined,
    });
  }

  const seen = new Set<string>();
  return out
    .filter((d) => (seen.has(d.id) ? false : (seen.add(d.id), true)))
    .map((d, i) => ({ d, i }))
    .sort((a, b) => SEVERITY_ORDER[a.d.severity] - SEVERITY_ORDER[b.d.severity] || a.i - b.i)
    .map(({ d }) => d);
}
