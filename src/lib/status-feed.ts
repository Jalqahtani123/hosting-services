import "server-only";
import { prisma } from "./prisma";
import { getSettings } from "./settings";
import { pingMinecraft } from "./network-ping";
import { hostGatewayIp } from "./joinability-probe";
import { buildStatusPayload, createTtlCache, HIDDEN_STATUSES, type LiveState, type StatusPayload, type StatusRow } from "./status-public";

export const STATUS_TTL_MS = 20_000;
const cache = createTtlCache<StatusPayload>(STATUS_TTL_MS);

type DbRow = StatusRow & { numericIp: string | null; port: number | null };

async function liveState(r: DbRow): Promise<LiveState> {
  if (r.status !== "RUNNING" || !r.numericIp || r.port === null) return { online: false, players: 0, max: 0, motd: "" };
  const host = process.env.PROBE_TARGET_HOST?.trim() || r.numericIp;
  let slp = await pingMinecraft(host, r.port).catch(() => null);
  // No NAT loopback from inside the host's network: retry through the Docker host before calling a running server offline.
  if (!slp && !process.env.PROBE_TARGET_HOST) {
    const gw = hostGatewayIp();
    if (gw) slp = await pingMinecraft(gw, r.port).catch(() => null);
  }
  return slp ? { online: true, players: slp.online, max: slp.max, motd: slp.description } : { online: false, players: 0, max: 0, motd: "" };
}

async function load(): Promise<StatusPayload> {
  const [settings, rows] = await Promise.all([
    getSettings(),
    prisma.server.findMany({
      where: { showOnStatus: true, subdomain: { not: null }, status: { notIn: [...HIDDEN_STATUSES] } },
      select: { name: true, software: true, bedrockEnabled: true, version: true, status: true, subdomain: true, edition: true, port: true, bedrockPort: true, numericIp: true, maxPlayers: true, showOnStatus: true },
      take: 100,
    }),
  ]);
  const states = new Map<DbRow, LiveState>();
  await Promise.all(rows.filter((r) => r.edition === "JAVA").map(async (r) => void states.set(r, await liveState(r))));
  return buildStatusPayload(rows, (r) => states.get(r as DbRow) ?? null, settings.domainSuffix);
}

/** Cached (about 20 s, single flight) public payload: the page and /api/status share it, so visitors never trigger per-request pings. */
export function getPublicStatus(): Promise<StatusPayload> {
  return cache.get(load);
}
