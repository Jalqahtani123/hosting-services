import type { ServerStatus, Software } from "@prisma/client";
import { classifyLine, ProvisionerError, type LogLine, type ProvisionerAdapter, type ServerWithNode, type Telemetry } from "./types";

/* ───────────── Pterodactyl / Pelican panel adapter ─────────────
 * Application API (PTERODACTYL_APP_KEY, "ptla_…")  → create / delete / rebuild servers
 * Client API      (PTERODACTYL_CLIENT_KEY, "ptlc_…") → power, console, files, backups
 * The client key must belong to the panel user that owns the servers (PTERODACTYL_OWNER_ID)
 * or to a panel admin.
 */

export function pteroConfigured(): boolean {
  return !!(process.env.PTERODACTYL_URL && process.env.PTERODACTYL_APP_KEY && process.env.PTERODACTYL_CLIENT_KEY);
}

function base(): string {
  const url = process.env.PTERODACTYL_URL;
  if (!url) throw new ProvisionerError("PTERODACTYL_URL is not configured");
  return url.replace(/\/$/, "");
}

export async function ptero<T>(api: "application" | "client", path: string, init: RequestInit = {}): Promise<T> {
  const key = api === "application" ? process.env.PTERODACTYL_APP_KEY : process.env.PTERODACTYL_CLIENT_KEY;
  if (!key) throw new ProvisionerError(`Pterodactyl ${api} API key is not configured`);
  const res = await fetch(`${base()}/api/${api}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      ...(init.body && typeof init.body === "string" && !(init.headers as Record<string, string> | undefined)?.["Content-Type"]
        ? { "Content-Type": "application/json" }
        : {}),
      ...(init.headers as Record<string, string> | undefined),
    },
    signal: init.signal ?? AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const text = await res.text();
    let detail = text.slice(0, 300);
    try {
      const j = JSON.parse(text) as { errors?: { detail?: string }[] };
      detail = j.errors?.map((e) => e.detail).join("; ") || detail;
    } catch {
      /* raw */
    }
    throw new ProvisionerError(`Pterodactyl ${res.status}: ${detail}`);
  }
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get("content-type") ?? "";
  return (ct.includes("json") ? await res.json() : await res.text()) as T;
}

function identifier(server: ServerWithNode): string {
  if (!server.pterodactylUuid) throw new ProvisionerError("Server is not linked to a Pterodactyl server (missing identifier)");
  return server.pterodactylUuid;
}

function eggFor(software: Software): number {
  const specific = process.env[`PTERODACTYL_EGG_${software}`];
  const fallback = process.env.PTERODACTYL_DEFAULT_EGG;
  const id = Number(specific ?? fallback);
  if (!id) throw new ProvisionerError(`No Pterodactyl egg configured for ${software} (set PTERODACTYL_EGG_${software} or PTERODACTYL_DEFAULT_EGG)`);
  return id;
}

type EggResponse = {
  attributes: {
    docker_image: string;
    startup: string;
    relationships?: { variables?: { data: { attributes: { env_variable: string; default_value: string } }[] } };
  };
};

function mapState(state: string): ServerStatus {
  switch (state) {
    case "running":
      return "RUNNING";
    case "starting":
      return "STARTING";
    case "stopping":
      return "STOPPING";
    default:
      return "STOPPED";
  }
}

/* Console streaming: Wings exposes logs over a websocket. We keep one connection per server
 * in memory, buffer the lines and close it after 2 minutes without readers. */
type Stream = { ws: WebSocket; lines: LogLine[]; lastRead: number; lastTs: number };
const g = globalThis as unknown as { __pteroStreams?: Map<string, Stream> };
const streams = (g.__pteroStreams ??= new Map<string, Stream>());

async function openStream(server: ServerWithNode): Promise<Stream> {
  const existing = streams.get(server.id);
  if (existing && existing.ws.readyState <= 1) {
    existing.lastRead = Date.now();
    return existing;
  }
  const { data } = await ptero<{ data: { token: string; socket: string } }>("client", `/servers/${identifier(server)}/websocket`);
  const WS = WebSocket as unknown as new (url: string, opts: { headers: Record<string, string> }) => WebSocket;
  const ws = new WS(data.socket, { headers: { Origin: base() } });
  const stream: Stream = { ws, lines: [], lastRead: Date.now(), lastTs: 0 };
  const pushLine = (text: string) => {
    const clean = text.replace(/\x1b\[[0-9;]*m/g, "").replace(/\r/g, "");
    const ts = Math.max(Date.now(), stream.lastTs + 1);
    stream.lastTs = ts;
    stream.lines.push({ ts, text: clean, level: classifyLine(clean) });
    if (stream.lines.length > 500) stream.lines.splice(0, stream.lines.length - 500);
  };
  ws.addEventListener("open", () => ws.send(JSON.stringify({ event: "auth", args: [data.token] })));
  ws.addEventListener("message", async (ev) => {
    const msg = JSON.parse(String(ev.data)) as { event: string; args?: string[] };
    if (msg.event === "auth success") ws.send(JSON.stringify({ event: "send logs", args: [null] }));
    else if (msg.event === "console output" || msg.event === "install output") msg.args?.forEach((a) => pushLine(a));
    else if (msg.event === "status") pushLine(`[panel] Server marked as ${msg.args?.[0]}`);
    else if (msg.event === "token expiring") {
      const fresh = await ptero<{ data: { token: string } }>("client", `/servers/${identifier(server)}/websocket`).catch(() => null);
      if (fresh) ws.send(JSON.stringify({ event: "auth", args: [fresh.data.token] }));
    }
  });
  ws.addEventListener("close", () => streams.delete(server.id));
  streams.set(server.id, stream);
  const reaper = setInterval(() => {
    if (Date.now() - stream.lastRead > 120_000) {
      ws.close();
      clearInterval(reaper);
    }
  }, 30_000);
  return stream;
}

export const pterodactylAdapter: ProvisionerAdapter = {
  kind: "PTERODACTYL",

  async install(server) {
    const nest = Number(process.env.PTERODACTYL_NEST_ID ?? 1);
    const eggId = eggFor(server.software);
    const egg = await ptero<EggResponse>("application", `/nests/${nest}/eggs/${eggId}?include=variables`);
    const environment: Record<string, string> = {};
    for (const v of egg.attributes.relationships?.variables?.data ?? []) environment[v.attributes.env_variable] = v.attributes.default_value;
    environment.MINECRAFT_VERSION = server.version;
    environment.VERSION = server.version;
    environment.MC_VERSION = server.version;

    const locationId = Number(server.node?.externalRef ?? process.env.PTERODACTYL_LOCATION_ID ?? 1);
    type Created = { attributes: { id: number; identifier: string; allocation: number } };
    const created = await ptero<Created>("application", "/servers", {
      method: "POST",
      body: JSON.stringify({
        name: server.name,
        user: Number(process.env.PTERODACTYL_OWNER_ID ?? 1),
        egg: eggId,
        docker_image: egg.attributes.docker_image,
        startup: egg.attributes.startup,
        environment,
        limits: { memory: server.ramGb * 1024, swap: 0, disk: server.storageGb * 1024, io: 500, cpu: server.cpuCores * 100 },
        feature_limits: { databases: server.databases, backups: server.backupSlots, allocations: 1 },
        deploy: { locations: [locationId], dedicated_ip: false, port_range: [] },
        start_on_completion: false,
        external_id: server.id,
      }),
    });
    type Full = { attributes: { relationships?: { allocations?: { data: { attributes: { ip: string; ip_alias?: string | null; port: number } }[] } } } };
    const full = await ptero<Full>("application", `/servers/${created.attributes.id}?include=allocations`);
    const alloc = full.attributes.relationships?.allocations?.data[0]?.attributes;
    return {
      pterodactylId: String(created.attributes.id),
      pterodactylUuid: created.attributes.identifier,
      numericIp: alloc ? alloc.ip_alias || alloc.ip : null,
      port: alloc?.port ?? null,
    };
  },

  async power(server, action) {
    await ptero("client", `/servers/${identifier(server)}/power`, { method: "POST", body: JSON.stringify({ signal: action }) });
    return action === "start" || action === "restart" ? "STARTING" : action === "kill" ? "STOPPED" : "STOPPING";
  },

  async telemetry(server): Promise<Telemetry> {
    type R = {
      attributes: {
        current_state: string;
        resources: { memory_bytes: number; cpu_absolute: number; uptime: number; disk_bytes?: number; network_rx_bytes?: number; network_tx_bytes?: number };
      };
    };
    const r = await ptero<R>("client", `/servers/${identifier(server)}/resources`);
    return {
      status: mapState(r.attributes.current_state),
      cpuPercent: Math.round(r.attributes.resources.cpu_absolute * 10) / 10,
      memoryMb: Math.round(r.attributes.resources.memory_bytes / 1024 / 1024),
      memoryLimitMb: server.ramGb * 1024,
      tps: null,
      players: 0,
      maxPlayers: 0,
      playerNames: [],
      uptimeSec: Math.floor(r.attributes.resources.uptime / 1000),
      diskMb: r.attributes.resources.disk_bytes != null ? Math.round(r.attributes.resources.disk_bytes / 1024 / 1024) : null,
      netRxBytes: r.attributes.resources.network_rx_bytes ?? null,
      netTxBytes: r.attributes.resources.network_tx_bytes ?? null,
      at: Date.now(),
    };
  },

  async logs(server, since) {
    const stream = await openStream(server);
    stream.lastRead = Date.now();
    return stream.lines.filter((l) => l.ts > since);
  },

  async command(server, command) {
    await ptero("client", `/servers/${identifier(server)}/command`, {
      method: "POST",
      body: JSON.stringify({ command: command.replace(/^\//, "") }),
    });
  },

  async applyStartup(server) {
    if (!server.pterodactylId) throw new ProvisionerError("Missing Pterodactyl server id");
    type Details = { attributes: { allocation: number } };
    const details = await ptero<Details>("application", `/servers/${server.pterodactylId}`);
    await ptero("application", `/servers/${server.pterodactylId}/build`, {
      method: "PATCH",
      body: JSON.stringify({
        allocation: details.attributes.allocation,
        memory: server.ramGb * 1024,
        swap: 0,
        disk: server.storageGb * 1024,
        io: 500,
        cpu: server.cpuCores * 100,
        feature_limits: { databases: server.databases, backups: server.backupSlots, allocations: 1 },
      }),
    });
  },

  async destroy(server) {
    if (server.pterodactylId) await ptero("application", `/servers/${server.pterodactylId}`, { method: "DELETE" });
  },
};
