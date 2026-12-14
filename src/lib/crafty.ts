import "server-only";
import http from "node:http";
import https from "node:https";
import { normalizeCraftyServer, type CraftyServer } from "./crafty-parse";

export type { CraftyServer } from "./crafty-parse";

/**
 * Crafty Controller 4 API client (https://docs.craftycontrol.com — API v2).
 *   CRAFTY_URL=https://192.168.1.50:8443   CRAFTY_API_TOKEN=<API token from Crafty → Panel Config → API Keys>
 *   CRAFTY_INSECURE_TLS=true only for Crafty's default self-signed certificate on your LAN.
 * Without configuration a realistic simulated fleet is shown so the monitor can be explored safely.
 */
export function craftyConfigured(): boolean {
  return !!(process.env.CRAFTY_URL && process.env.CRAFTY_API_TOKEN);
}

export class CraftyError extends Error {}

function request(method: string, path: string, body?: string, contentType = "application/json"): Promise<{ status: number; text: string }> {
  const base = new URL(process.env.CRAFTY_URL!.replace(/\/$/, "") + "/api/v2" + path);
  const lib = base.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(
      base,
      {
        method,
        headers: {
          Authorization: `Bearer ${process.env.CRAFTY_API_TOKEN}`,
          Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": contentType, "Content-Length": Buffer.byteLength(body) } : {}),
        },
        timeout: 10_000,
        ...(base.protocol === "https:" ? { rejectUnauthorized: process.env.CRAFTY_INSECURE_TLS !== "true" } : {}),
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
      },
    );
    req.on("timeout", () => req.destroy(new CraftyError("Crafty Controller did not respond in time")));
    req.on("error", (err) => reject(new CraftyError(`Cannot reach Crafty Controller: ${err.message}`)));
    if (body !== undefined) req.write(body);
    req.end();
  });
}

async function crafty<T>(method: string, path: string, body?: unknown, contentType?: string): Promise<T> {
  const payload = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
  const res = await request(method, path, payload, contentType);
  let json: { status?: string; data?: T; error?: string; error_data?: string } = {};
  try {
    json = JSON.parse(res.text);
  } catch {
    if (res.status >= 400) throw new CraftyError(`Crafty API ${res.status}`);
  }
  if (res.status >= 400 || json.status === "error") throw new CraftyError(`Crafty API ${res.status}: ${json.error_data ?? json.error ?? "request failed"}`);
  return json.data as T;
}

/* ───────────── Simulated fleet (no CRAFTY_URL) ───────────── */

type MockServer = CraftyServer & { cpuBase: number; memMax: number };
const g = globalThis as unknown as { __craftyMock?: Map<string, MockServer>; __craftyLogs?: Map<string, string[]> };

function mockFleet(): Map<string, MockServer> {
  if (g.__craftyMock) return g.__craftyMock;
  const base = (id: string, name: string, version: string, running: boolean, memMax: number, port: number, players: string[], crashed = false): MockServer => ({
    id, name, type: "minecraft-java", version, running, crashed, cpuPercent: 0, memMb: 0, memPercent: 0, players: players.length,
    maxPlayers: 50, playerNames: players, port, worldSize: `${(Math.random() * 4 + 0.5).toFixed(1)}GB`, startedAt: running ? new Date(Date.now() - 3_600_000 * 7).toISOString() : null,
    cpuBase: 10 + players.length * 8, memMax,
  });
  g.__craftyMock = new Map(
    [
      base("6f1c2b7e-1a2b-4c3d-9e8f-111111111111", "rumours s2", "Paper 1.21.11", true, 6144, 19135, ["CrystalGod", "MaceMain", "DriftKing"]),
      base("6f1c2b7e-1a2b-4c3d-9e8f-222222222222", "Lobby (Velocity)", "Velocity 3.4.0", true, 1024, 25577, []),
      base("6f1c2b7e-1a2b-4c3d-9e8f-333333333333", "Lifesteal SMP", "Purpur 1.21.11", false, 8192, 25570, []),
      base("6f1c2b7e-1a2b-4c3d-9e8f-444444444444", "Staff Build World", "Paper 1.21.4", true, 4096, 25571, ["Builder42"]),
      base("6f1c2b7e-1a2b-4c3d-9e8f-555555555555", "Old Factions 1.8", "Spigot 1.8.9", false, 4096, 25572, [], true),
    ].map((s) => [s.id, s]),
  );
  return g.__craftyMock;
}

function mockTick(s: MockServer): CraftyServer {
  if (s.running) {
    s.cpuPercent = Math.round(Math.max(1, Math.min(100, s.cpuBase + (Math.random() - 0.5) * 12)) * 10) / 10;
    s.memMb = Math.round(s.memMax * (0.45 + s.players * 0.05 + Math.random() * 0.05));
    s.memPercent = Math.round((s.memMb / s.memMax) * 1000) / 10;
  } else {
    s.cpuPercent = 0;
    s.memMb = 0;
    s.memPercent = 0;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { cpuBase, memMax, ...pub } = s;
  return { ...pub };
}

function mockLog(id: string, line: string) {
  const logs = (g.__craftyLogs ??= new Map()).get(id) ?? [];
  logs.push(`[${new Date().toISOString().slice(11, 19)} INFO]: ${line}`);
  g.__craftyLogs!.set(id, logs.slice(-300));
}

/* ───────────── Public API ───────────── */

export async function listCraftyServers(): Promise<{ mode: "live" | "mock"; servers: CraftyServer[]; error?: string }> {
  if (!craftyConfigured()) return { mode: "mock", servers: [...mockFleet().values()].map(mockTick) };
  try {
    const list = await crafty<Record<string, unknown>[]>("GET", "/servers");
    const servers = await Promise.all(
      (list ?? []).map(async (srv) => {
        const id = String(srv.server_id ?? srv.server_uuid ?? "");
        const stats = await crafty<Record<string, unknown>>("GET", `/servers/${id}/stats`).catch(() => null);
        return normalizeCraftyServer(srv, stats);
      }),
    );
    return { mode: "live", servers };
  } catch (err) {
    return { mode: "live", servers: [], error: err instanceof Error ? err.message : "Crafty request failed" };
  }
}

export async function getCraftyServer(id: string): Promise<CraftyServer> {
  if (!craftyConfigured()) {
    const s = mockFleet().get(id);
    if (!s) throw new CraftyError("Crafty server not found");
    return mockTick(s);
  }
  const [srv, stats] = await Promise.all([crafty<Record<string, unknown>>("GET", `/servers/${id}`), crafty<Record<string, unknown>>("GET", `/servers/${id}/stats`)]);
  return normalizeCraftyServer(srv, stats);
}

export type CraftyAction = "start" | "stop" | "restart" | "kill";

export async function craftyAction(id: string, action: CraftyAction): Promise<void> {
  if (!craftyConfigured()) {
    const s = mockFleet().get(id);
    if (!s) throw new CraftyError("Crafty server not found");
    s.running = action === "start" || action === "restart";
    s.crashed = false;
    s.startedAt = s.running ? new Date().toISOString() : null;
    if (!s.running) {
      s.players = 0;
      s.playerNames = [];
    }
    mockLog(id, `Crafty: ${action} requested from hosting panel`);
    return;
  }
  await crafty("POST", `/servers/${id}/action/${action}_server`);
}

export async function craftyCommand(id: string, command: string): Promise<void> {
  if (!craftyConfigured()) {
    mockLog(id, `> ${command}`);
    return;
  }
  await crafty("POST", `/servers/${id}/stdin`, command, "text/plain");
}

export async function craftyLogs(id: string): Promise<string[]> {
  if (!craftyConfigured()) return g.__craftyLogs?.get(id) ?? [`[panel] Simulated Crafty server ${id.slice(0, 8)} — set CRAFTY_URL to stream real logs.`];
  const lines = await crafty<string[]>("GET", `/servers/${id}/logs?file=false&colors=false&raw=true&html=false`);
  return Array.isArray(lines) ? lines.map(String) : [];
}
