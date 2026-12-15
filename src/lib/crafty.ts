import "server-only";
import http from "node:http";
import https from "node:https";
import { normalizeCraftyServer, type CraftyServer } from "./crafty-parse";
import {
  EULA_TEXT,
  buildConfigPatch,
  buildCreatePayload,
  craftyRelPath,
  guardName,
  guardPath,
  joinGuarded,
  normalizeBackups,
  normalizeFileList,
  normalizeStats,
  parseNewServerId,
  patchServerProperties,
  toCraftyPowerAction,
  type ConfigPatchInput,
  type CraftyBackup,
  type CraftyFileEntry,
  type CraftyPowerAction,
  type CraftyStats,
  type CreateDedicatedInput,
} from "./crafty-payload";

export type { CraftyServer } from "./crafty-parse";
export type { CraftyBackup, CraftyFileEntry, CraftyPowerAction, CraftyStats } from "./crafty-payload";

/**
 * Crafty Controller 4 API v2 client (https://docs.craftycontrol.com).
 *   CRAFTY_URL=https://192.168.1.50:8443
 *   CRAFTY_API_TOKEN=<Crafty → User → API Keys>
 *   CRAFTY_ALLOW_SELF_SIGNED_TLS=true   (CRAFTY_INSECURE_TLS=true is accepted as a legacy alias)
 *   CRAFTY_SERVERS_DIR=/crafty/servers  (optional: Crafty's servers directory mounted into this container)
 *   CRAFTY_NODE_ID=zimaos-local         (optional label stored on panel-provisioned servers)
 * There is no simulated fleet: when not configured nothing is listed and every call fails with a clear message.
 */
export function craftyConfigured(): boolean {
  return !!(process.env.CRAFTY_URL && process.env.CRAFTY_API_TOKEN);
}

export function craftyNodeLabel(): string {
  return process.env.CRAFTY_NODE_ID?.trim() || "zimaos-local";
}

export function craftyServersDir(): string | null {
  return process.env.CRAFTY_SERVERS_DIR?.trim() || null;
}

function allowSelfSigned(): boolean {
  return process.env.CRAFTY_ALLOW_SELF_SIGNED_TLS === "true" || process.env.CRAFTY_INSECURE_TLS === "true";
}

export class CraftyError extends Error {
  name = "CraftyError";
}

type Body = string | Buffer | undefined;

function request(method: string, path: string, body: Body, headers: Record<string, string>, timeoutMs: number): Promise<{ status: number; text: string }> {
  if (!craftyConfigured()) return Promise.reject(new CraftyError("Crafty Controller is not configured (set CRAFTY_URL and CRAFTY_API_TOKEN)"));
  const url = new URL(process.env.CRAFTY_URL!.replace(/\/$/, "") + "/api/v2" + path);
  const lib = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(
      url,
      {
        method,
        headers: {
          Authorization: `Bearer ${process.env.CRAFTY_API_TOKEN}`,
          Accept: "application/json",
          ...(body !== undefined ? { "Content-Length": String(Buffer.byteLength(body)) } : {}),
          ...headers,
        },
        timeout: timeoutMs,
        ...(url.protocol === "https:" ? { rejectUnauthorized: !allowSelfSigned() } : {}),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
      },
    );
    req.on("timeout", () => req.destroy(new CraftyError("Crafty Controller did not respond in time")));
    req.on("error", (err) => reject(err instanceof CraftyError ? err : new CraftyError(`Cannot reach Crafty Controller: ${err.message}`)));
    if (body !== undefined) req.write(body);
    req.end();
  });
}

type Opts = { json?: unknown; text?: string; raw?: Buffer; contentType?: string; timeoutMs?: number };

async function crafty<T>(method: string, path: string, opts: Opts = {}): Promise<T> {
  let body: Body;
  let contentType = opts.contentType;
  if (opts.json !== undefined) {
    body = JSON.stringify(opts.json);
    contentType ??= "application/json";
  } else if (opts.text !== undefined) {
    body = opts.text;
    contentType ??= "text/plain";
  } else if (opts.raw) {
    body = opts.raw;
  }
  const res = await request(method, path, body, contentType ? { "Content-Type": contentType } : {}, opts.timeoutMs ?? 10_000);
  let json: { status?: string; data?: T; error?: string; error_data?: string } = {};
  try {
    json = JSON.parse(res.text);
  } catch {
    if (res.status >= 400) throw new CraftyError(`Crafty API ${res.status}: ${res.status === 401 || res.status === 403 ? "token rejected" : "request failed"}`);
  }
  if (res.status === 401 || res.status === 403) throw new CraftyError(`Crafty API ${res.status}: the API token was rejected or lacks permission`);
  if (res.status >= 400 || json.status === "error") throw new CraftyError(`Crafty API ${res.status}: ${json.error_data ?? json.error ?? "request failed"}`);
  return json.data as T;
}

const sid = (id: string) => encodeURIComponent(id);

/* ───────────── Listing / reading ───────────── */

export async function listCraftyServers(): Promise<{ mode: "unconfigured" | "live"; servers: CraftyServer[]; error?: string }> {
  if (!craftyConfigured()) return { mode: "unconfigured", servers: [] };
  try {
    const list = await crafty<Record<string, unknown>[]>("GET", "/servers");
    const servers = await Promise.all(
      (list ?? []).map(async (srv) => {
        const id = String(srv.server_id ?? srv.server_uuid ?? "");
        const stats = await crafty<Record<string, unknown>>("GET", `/servers/${sid(id)}/stats`).catch(() => null);
        return normalizeCraftyServer(srv, stats);
      }),
    );
    return { mode: "live", servers };
  } catch (err) {
    return { mode: "live", servers: [], error: err instanceof Error ? err.message : "Crafty request failed" };
  }
}

/** Stored startup command per Crafty server id (one cheap list call) — used to confirm vCPU enforcement. null when Crafty can't be read. */
export async function listCraftyCommands(): Promise<Map<string, string> | null> {
  if (!craftyConfigured()) return null;
  try {
    const list = await crafty<Record<string, unknown>[]>("GET", "/servers");
    const out = new Map<string, string>();
    for (const srv of list ?? []) {
      const id = String(srv.server_id ?? srv.server_uuid ?? "");
      if (id && typeof srv.execution_command === "string") out.set(id, srv.execution_command);
    }
    return out;
  } catch {
    return null;
  }
}

export async function getCraftyServer(id: string): Promise<CraftyServer> {
  const [srv, stats] = await Promise.all([crafty<Record<string, unknown>>("GET", `/servers/${sid(id)}`), crafty<Record<string, unknown>>("GET", `/servers/${sid(id)}/stats`).catch(() => null)]);
  return normalizeCraftyServer(srv, stats);
}

export async function getCraftyServerStats(id: string): Promise<CraftyStats> {
  const [srv, stats] = await Promise.all([crafty<Record<string, unknown>>("GET", `/servers/${sid(id)}`).catch(() => null), crafty<Record<string, unknown>>("GET", `/servers/${sid(id)}/stats`)]);
  return normalizeStats(srv, stats);
}

/* ───────────── Power / console / logs ───────────── */

export async function sendCraftyPowerAction(id: string, action: CraftyPowerAction): Promise<void> {
  await crafty("POST", `/servers/${sid(id)}/action/${toCraftyPowerAction(action)}`);
}

export type CraftyAction = "start" | "stop" | "restart" | "kill";

/** Short-name wrapper kept for existing callers (monitor, provisioner). */
export async function craftyAction(id: string, action: CraftyAction): Promise<void> {
  await sendCraftyPowerAction(id, toCraftyPowerAction(action));
}

export async function sendCraftyConsoleCommand(id: string, command: string): Promise<void> {
  const text = command.replace(/[\r\n]+/g, " ").trim();
  if (!text) throw new CraftyError("Empty command");
  await crafty("POST", `/servers/${sid(id)}/stdin`, { text });
}

export async function getCraftyServerLogs(id: string): Promise<string[]> {
  const lines = await crafty<string[] | string>("GET", `/servers/${sid(id)}/logs?file=false&colors=false&raw=true&html=false`);
  if (Array.isArray(lines)) return lines.map(String);
  return typeof lines === "string" ? lines.split(/\r?\n/).filter(Boolean) : [];
}

/* ───────────── Files (ASSUMED endpoint shapes — see crafty-payload.ts) ───────────── */

export async function craftyListFiles(id: string, dir: string): Promise<CraftyFileEntry[]> {
  const d = guardPath(dir);
  const data = await crafty<unknown>("POST", `/servers/${sid(id)}/files`, { json: { page: "files", path: craftyRelPath(d) || "." } });
  return normalizeFileList(data, d);
}

export async function craftyReadFile(id: string, file: string): Promise<string> {
  const rel = craftyRelPath(file);
  if (!rel) throw new CraftyError("Not a file");
  const data = await crafty<unknown>("GET", `/servers/${sid(id)}/files?path=${encodeURIComponent(rel)}`);
  if (typeof data === "string") return data;
  if (data && typeof data === "object" && typeof (data as { contents?: unknown }).contents === "string") return (data as { contents: string }).contents;
  return String(data ?? "");
}

export async function craftyWriteFile(id: string, file: string, contents: string): Promise<void> {
  const rel = craftyRelPath(file);
  if (!rel) throw new CraftyError("Not a file");
  await crafty("PATCH", `/servers/${sid(id)}/files`, { json: { path: rel, contents } });
}

export async function craftyMkdir(id: string, dir: string, name: string): Promise<void> {
  const target = joinGuarded(dir, name);
  const parent = guardPath(dir);
  await crafty("PUT", `/servers/${sid(id)}/files`, { json: { parent: craftyRelPath(parent) || ".", name: guardName(name), directory: true, path: craftyRelPath(target) } });
}

export async function craftyDeleteFiles(id: string, paths: string[]): Promise<void> {
  for (const p of paths) {
    const rel = craftyRelPath(p);
    if (!rel) throw new CraftyError("Refusing to delete the server root");
    await crafty("DELETE", `/servers/${sid(id)}/files`, { json: { filename: rel, path: rel } });
  }
}

export async function craftyRenameFile(id: string, from: string, to: string): Promise<void> {
  const a = craftyRelPath(from);
  const b = craftyRelPath(to);
  if (!a || !b) throw new CraftyError("Invalid path");
  await crafty("PATCH", `/servers/${sid(id)}/files/rename`, { json: { path: a, name: b } });
}

export async function craftyUploadFile(id: string, dir: string, name: string, data: Buffer): Promise<void> {
  const target = joinGuarded(dir, name);
  const boundary = `----panel${Buffer.from(target).toString("hex").slice(0, 16)}${data.length}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="path"\r\n\r\n${craftyRelPath(target)}\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${guardName(name).replace(/"/g, "")}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  await crafty("POST", `/servers/${sid(id)}/files/upload`, { raw: Buffer.concat([head, data, tail]), contentType: `multipart/form-data; boundary=${boundary}`, timeoutMs: 120_000 });
}

/* ───────────── Backups (ASSUMED list/restore shapes; backup_server action is documented) ───────────── */

export async function craftyTriggerBackup(id: string): Promise<void> {
  await crafty("POST", `/servers/${sid(id)}/action/backup_server`);
}

export async function craftyListBackups(id: string): Promise<CraftyBackup[]> {
  return normalizeBackups(await crafty<unknown>("GET", `/servers/${sid(id)}/backups`));
}

export async function craftyRestoreBackup(id: string, backupId: string): Promise<void> {
  await crafty("POST", `/servers/${sid(id)}/backups/restore`, { json: { file: guardName(backupId), backup_id: guardName(backupId) }, timeoutMs: 120_000 });
}

/* ───────────── Provisioning ───────────── */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The jar download runs inside Crafty; wait (bounded) until server.properties exists so we can edit it. */
async function waitForProperties(id: string, tries: number, delayMs: number): Promise<string | null> {
  for (let i = 0; i < tries; i++) {
    try {
      const text = await craftyReadFile(id, "/server.properties");
      if (text) return text;
    } catch {
      /* not there yet */
    }
    if (i < tries - 1) await sleep(delayMs);
  }
  return null;
}

/** Creates a dedicated customer server in Crafty, pins its port + RAM, accepts the EULA and starts it. Returns the Crafty server id. */
export async function createDedicatedCraftyServer(input: CreateDedicatedInput): Promise<string> {
  const data = await crafty<unknown>("POST", "/servers", { json: buildCreatePayload(input), timeoutMs: 120_000 });
  const craftyServerId = parseNewServerId(data);
  if (!craftyServerId) throw new CraftyError("Crafty created the server but did not return its id");
  try {
    await updateCraftyServerConfig(craftyServerId, { ramGb: input.ramGb, port: input.port, vcpuCount: input.vcpuCount, maxPlayers: input.maxPlayers }, { waitForFiles: true });
    await craftyWriteFile(craftyServerId, "/eula.txt", EULA_TEXT);
    await sendCraftyPowerAction(craftyServerId, "start_server");
  } catch (err) {
    // Do not leave a half-configured server behind.
    await deleteCraftyServer(craftyServerId).catch(() => undefined);
    throw err;
  }
  return craftyServerId;
}

/** Rewrites -Xms/-Xmx + Aikar flags and/or the port (Crafty config AND server.properties). */
export async function updateCraftyServerConfig(id: string, input: ConfigPatchInput, opts: { waitForFiles?: boolean } = {}): Promise<void> {
  const current = await crafty<Record<string, unknown>>("GET", `/servers/${sid(id)}`);
  const patch = buildConfigPatch(current, input);
  if (Object.keys(patch).length) await crafty("PATCH", `/servers/${sid(id)}`, { json: patch });
  if (input.port !== undefined || input.maxPlayers) {
    const existing = opts.waitForFiles ? await waitForProperties(id, 20, 2000) : await craftyReadFile(id, "/server.properties").catch(() => null);
    await craftyWriteFile(id, "/server.properties", patchServerProperties(existing ?? "", { port: input.port, maxPlayers: input.maxPlayers }));
  }
}

export async function deleteCraftyServer(id: string): Promise<void> {
  await crafty("DELETE", `/servers/${sid(id)}`);
}
