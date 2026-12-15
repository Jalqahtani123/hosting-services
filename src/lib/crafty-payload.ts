/**
 * Pure request-body builders and response normalizers for the Crafty Controller 4 API v2.
 * No I/O here — everything is unit-tested in tests/crafty.test.ts.
 *
 * Shapes that are DOCUMENTED by Crafty (swagger): POST /servers creation schema, /servers/{id}/action/{action},
 * /servers/{id}/stats, /servers/{id}/stdin, /servers/{id}/logs, PATCH /servers/{id}.
 * Shapes that are ASSUMED (best knowledge of 4.x, not verified against a live instance): the /files endpoints and
 * the backup list/restore endpoints — see the "assumed" markers below.
 */
import { AIKAR_FLAGS } from "./jvm";
import { parseProperties, updateProperties } from "./properties";

export type CraftyPowerAction = "start_server" | "stop_server" | "restart_server" | "kill_server";
export const CRAFTY_POWER_ACTIONS: CraftyPowerAction[] = ["start_server", "stop_server", "restart_server", "kill_server"];

/** Map the short names used elsewhere in the panel to Crafty action names. */
export function toCraftyPowerAction(a: string): CraftyPowerAction {
  const full = a.endsWith("_server") ? a : `${a}_server`;
  if (!(CRAFTY_POWER_ACTIONS as string[]).includes(full)) throw new Error(`Unknown Crafty power action: ${a}`);
  return full as CraftyPowerAction;
}

/* ───────────── Server creation ───────────── */

export type CraftySoftwareType = "paper" | "purpur" | "vanilla" | "fabric" | "forge";

export function craftySoftwareType(software: string): CraftySoftwareType {
  const s = software.toLowerCase();
  if (s === "paper" || s === "purpur" || s === "vanilla" || s === "fabric" || s === "forge") return s;
  throw new Error(`${software} servers cannot be created through Crafty Controller from the panel (supported: Paper, Purpur, Vanilla, Fabric, Forge)`);
}

export function craftyServerName(serverId: string, subdomain: string | null | undefined, port: number): string {
  return `cust_${serverId.slice(0, 8)}_${subdomain || port}`;
}

export type CreateDedicatedInput = {
  serverId: string;
  name: string;
  subdomain?: string | null;
  port: number;
  bedrockPort?: number | null;
  ramGb: number;
  software: string;
  version: string;
  /** Enforced vCPU count → -XX:ActiveProcessorCount (omit for legacy servers) */
  vcpuCount?: number | null;
  /** Enforced max-players → written to server.properties */
  maxPlayers?: number | null;
};

export function buildCreatePayload(i: CreateDedicatedInput) {
  const ram = Math.max(1, Math.floor(i.ramGb));
  return {
    name: craftyServerName(i.serverId, i.subdomain, i.port),
    monitoring_type: "minecraft_java",
    minecraft_java_monitoring_data: { host: "127.0.0.1", port: i.port },
    create_type: "minecraft_java",
    minecraft_java_create_data: {
      create_type: "download_jar",
      download_jar_create_data: {
        category: "mc_java",
        type: craftySoftwareType(i.software),
        version: i.version,
        mem_min: ram,
        mem_max: ram,
        server_properties_port: i.port,
        agree_to_eula: true,
      },
    },
  };
}

/** Crafty answers with the new id under different keys depending on the 4.x minor version. */
export function parseNewServerId(data: unknown): string | null {
  if (typeof data === "string" && data) return data;
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const id = d.new_server_id ?? d.new_server_uuid ?? d.server_id;
  return id ? String(id) : null;
}

/* ───────────── JVM flags / config ───────────── */

/** `-Xms{n}G -Xmx{n}G` + Aikar flags, as the argument list placed before `-jar`. */
export function jvmFlagList(ramGb: number, vcpuCount?: number | null): string[] {
  const g = Math.max(1, Math.floor(ramGb));
  return [`-Xms${g}G`, `-Xmx${g}G`, ...(vcpuCount ? [processorFlag(vcpuCount)] : []), ...AIKAR_FLAGS];
}

/** The JVM flag that limits the processors the JVM (GC threads, ForkJoin pool, availableProcessors) sees. */
export function processorFlag(vcpuCount: number): string {
  return `-XX:ActiveProcessorCount=${Math.max(1, Math.floor(vcpuCount))}`;
}

/** The ActiveProcessorCount value in an execution command, or null when the flag is absent. */
export function activeProcessorCount(command: string | null | undefined): number | null {
  const m = String(command ?? "").match(/-XX:ActiveProcessorCount=(\d+)/);
  return m ? Number(m[1]) : null;
}

/**
 * True when the startup command really pins the JVM to `vcpuCount` processors (flag present with the same value).
 * `vcpuCount` null/0 (legacy server without an enforced value) is never "enforced".
 */
export function vcpuEnforced(command: string | null | undefined, vcpuCount: number | null | undefined): boolean {
  if (!vcpuCount || vcpuCount < 1) return false;
  return activeProcessorCount(command) === Math.floor(vcpuCount);
}

/**
 * Rewrite (or inject) -Xms/-Xmx in an execution command; adds the Aikar flags when none of the G1 flags are present.
 * Everything else (jar name, other flags) is preserved.
 */
export function rewriteJvmFlags(command: string, ramGb: number, opts: { aikar?: boolean; vcpuCount?: number | null } = {}): string {
  const g = Math.max(1, Math.floor(ramGb));
  let cmd = command.trim();
  const hadXms = /-Xms\S+/.test(cmd);
  const hadXmx = /-Xmx\S+/.test(cmd);
  cmd = cmd.replace(/-Xms\S+/g, `-Xms${g}G`).replace(/-Xmx\S+/g, `-Xmx${g}G`);
  const inject: string[] = [];
  if (opts.vcpuCount) {
    if (/-XX:ActiveProcessorCount=\S+/.test(cmd)) cmd = cmd.replace(/-XX:ActiveProcessorCount=\S+/g, processorFlag(opts.vcpuCount));
    else inject.push(processorFlag(opts.vcpuCount));
  }
  if (!hadXms) inject.push(`-Xms${g}G`);
  if (!hadXmx) inject.push(`-Xmx${g}G`);
  if (opts.aikar !== false && !/-XX:\+UseG1GC|-XX:\+UseZGC/.test(cmd)) inject.push(...AIKAR_FLAGS);
  if (inject.length) {
    if (/^\S*java\S*\s/.test(cmd)) cmd = cmd.replace(/^(\S*java\S*)\s/, `$1 ${inject.join(" ")} `);
    else cmd = `java ${inject.join(" ")} ${cmd}`;
  }
  return cmd.replace(/\s{2,}/g, " ");
}

export type ConfigPatchInput = { ramGb?: number; port?: number; vcpuCount?: number | null; maxPlayers?: number | null };

/** PATCH /servers/{id} body for a RAM / port change, given the current server object. */
export function buildConfigPatch(current: Record<string, unknown>, input: ConfigPatchInput): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (input.port !== undefined) {
    if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) throw new Error("Invalid port");
    patch.server_port = input.port;
  }
  if (input.ramGb !== undefined) {
    const cmd = String(current.execution_command ?? "");
    patch.execution_command = rewriteJvmFlags(cmd || "java -jar server.jar nogui", input.ramGb, { vcpuCount: input.vcpuCount });
  } else if (input.vcpuCount) {
    const cmd = String(current.execution_command ?? "");
    const g = Math.max(1, Math.floor(Number(/-Xmx(\d+)G/i.exec(cmd)?.[1] ?? 1)));
    patch.execution_command = rewriteJvmFlags(cmd || "java -jar server.jar nogui", g, { vcpuCount: input.vcpuCount });
  }
  return patch;
}

export function patchServerProperties(text: string, input: { port?: number; maxPlayers?: number | null }): string {
  const updates: Record<string, string> = {};
  if (input.maxPlayers) updates["max-players"] = String(Math.max(1, Math.floor(input.maxPlayers)));
  if (input.port !== undefined) {
    updates["server-port"] = String(input.port);
    updates["query.port"] = String(input.port);
  }
  return updateProperties(text, updates);
}

export function readPropertiesPort(text: string): number | null {
  const n = Number(parseProperties(text)["server-port"]);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const EULA_TEXT = "# Accepted via hosting panel\neula=true\n";

/* ───────────── Stats ───────────── */

export type CraftyStats = {
  running: boolean;
  cpuPercent: number;
  memUsedMb: number;
  memMaxMb: number;
  onlinePlayers: number;
  maxPlayers: number;
  playerList: string[];
  version: string;
  uptimeSeconds: number;
};

function memMb(value: unknown): number {
  if (typeof value === "number") return Math.round(value);
  const m = String(value ?? "").trim().match(/^([\d.]+)\s*([KMGT]?)i?B?$/i);
  if (!m) return 0;
  const n = Number(m[1]);
  const u = m[2].toUpperCase();
  return Math.round(n * (u === "T" ? 1024 * 1024 : u === "G" ? 1024 : u === "K" ? 1 / 1024 : u === "" ? 1 / (1024 * 1024) : 1));
}

function players(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  const s = String(value ?? "").trim();
  if (!s || s === "[]" || s === "False" || s === "None") return [];
  return s.replace(/^\[|\]$/g, "").split(",").map((x) => x.trim().replace(/^['"]|['"]$/g, "")).filter(Boolean);
}

const truthy = (v: unknown) => v === true || v === "true" || v === "True" || v === 1;

/** Seconds since a Crafty `started` timestamp ("2025-01-02 10:11:12" or ISO); 0 when unparsable. */
export function uptimeFrom(started: unknown, nowMs: number): number {
  if (!started || started === "False") return 0;
  const raw = String(started);
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : raw.replace(" ", "T") + "Z");
  return Number.isFinite(t) ? Math.max(0, Math.floor((nowMs - t) / 1000)) : 0;
}

export function normalizeStats(server: Record<string, unknown> | null, stats: Record<string, unknown> | null, nowMs = Date.now()): CraftyStats {
  const s = stats ?? {};
  const list = players(s.players);
  const running = truthy(s.running);
  const maxFromCommand = (() => {
    const m = String(server?.execution_command ?? "").match(/-Xmx(\d+)([GMK])/i);
    if (!m) return 0;
    return m[2].toUpperCase() === "G" ? Number(m[1]) * 1024 : m[2].toUpperCase() === "M" ? Number(m[1]) : 0;
  })();
  const used = memMb(s.mem);
  const pct = Number(s.mem_percent ?? 0) || 0;
  return {
    running,
    cpuPercent: Math.round((Number(s.cpu ?? 0) || 0) * 10) / 10,
    memUsedMb: used,
    memMaxMb: maxFromCommand || (pct > 0 ? Math.round(used / (pct / 100)) : 0),
    onlinePlayers: Number(s.online ?? list.length) || 0,
    maxPlayers: Number(s.max ?? 0) || 0,
    playerList: list,
    version: String(s.version ?? server?.version ?? ""),
    uptimeSeconds: running ? uptimeFrom(s.started, nowMs) : 0,
  };
}

/* ───────────── Paths (traversal guard) ───────────── */

/** Normalizes to an absolute posix path inside the server root. Throws on traversal, NUL bytes or Windows drive escapes. */
export function guardPath(p: string): string {
  const raw = String(p ?? "").replace(/\\/g, "/");
  if (raw.includes("\0")) throw new Error("Invalid path");
  if (/^[a-zA-Z]:/.test(raw)) throw new Error("Path escapes server directory");
  const parts: string[] = [];
  for (const seg of raw.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") throw new Error("Path escapes server directory");
    parts.push(seg);
  }
  return "/" + parts.join("/");
}

export function guardName(name: string): string {
  const n = String(name ?? "").replace(/\\/g, "/").split("/").pop() ?? "";
  if (!n || n === "." || n === ".." || n.includes("\0")) throw new Error("Invalid file name");
  return n;
}

export function joinGuarded(dir: string, name: string): string {
  const d = guardPath(dir);
  return (d === "/" ? "" : d) + "/" + guardName(name);
}

/** Crafty paths are relative to the server folder (no leading slash). */
export function craftyRelPath(p: string): string {
  return guardPath(p).slice(1);
}

/* ───────────── File endpoints (ASSUMED shapes) ───────────── */

export type CraftyFileEntry = { name: string; path: string; isDir: boolean; size: number; modifiedAt: string };

/**
 * ASSUMED: POST /servers/{id}/files {page:"files", path:"<rel>"} → data: [{path,name,dir,size?,modified?}…]
 * (also tolerates an object with a `files` array or entries keyed by name).
 */
export function normalizeFileList(data: unknown, dir: string): CraftyFileEntry[] {
  const base = guardPath(dir);
  let rows: unknown[] = [];
  if (Array.isArray(data)) rows = data;
  else if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    if (Array.isArray(d.files)) rows = d.files;
    else rows = Object.entries(d).map(([name, v]) => (v && typeof v === "object" ? { name, ...(v as object) } : { name }));
  }
  const out: CraftyFileEntry[] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const e = r as Record<string, unknown>;
    const full = String(e.path ?? e.name ?? "");
    const name = String(e.name ?? full.split(/[\\/]/).pop() ?? "");
    if (!name || name === "." || name === "..") continue;
    out.push({
      name,
      path: (base === "/" ? "" : base) + "/" + name,
      isDir: truthy(e.dir) || truthy(e.is_dir) || truthy(e.isDir) || e.type === "dir" || e.type === "directory",
      size: Number(e.size ?? 0) || 0,
      modifiedAt: e.modified ? new Date(String(e.modified)).toISOString() : e.modifiedAt ? String(e.modifiedAt) : new Date(0).toISOString(),
    });
  }
  return out.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
}

/* ───────────── Backups (ASSUMED list shape) ───────────── */

export type CraftyBackup = { id: string; name: string; sizeBytes: number; createdAt: string | null };

export function normalizeBackups(data: unknown): CraftyBackup[] {
  const list = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { backups?: unknown }).backups) ? (data as { backups: unknown[] }).backups : [];
  return list
    .filter((b): b is Record<string, unknown> => !!b && typeof b === "object")
    .map((b) => ({
      id: String(b.backup_id ?? b.id ?? b.file ?? b.name ?? ""),
      name: String(b.file ?? b.name ?? b.backup_id ?? ""),
      sizeBytes: Number(b.size ?? 0) || 0,
      createdAt: b.created ? String(b.created) : b.date ? String(b.date) : null,
    }))
    .filter((b) => b.id);
}
