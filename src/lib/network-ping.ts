import "server-only";
import net from "node:net";
import { prisma } from "./prisma";
import { getCraftyServer } from "./crafty";
import { buildHandshake, buildStatusRequest, parseStatusJson, tryParseStatusFrame, type SlpStatus } from "./network-ping-core";

export const PING_TIMEOUT_MS = 1500;

/** Minecraft Server List Ping over TCP. Resolves null when the server is unreachable, slow or answers garbage. */
export function pingMinecraft(host: string, port: number, timeoutMs = PING_TIMEOUT_MS): Promise<SlpStatus | null> {
  return new Promise((resolve) => {
    let done = false;
    let chunks = Buffer.alloc(0);
    const socket = net.connect({ host, port });
    const finish = (r: SlpStatus | null) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(r);
    };
    socket.setTimeout(timeoutMs, () => finish(null));
    socket.on("error", () => finish(null));
    socket.on("close", () => finish(null));
    socket.on("connect", () => {
      socket.write(Buffer.concat([buildHandshake(host, port), buildStatusRequest()]));
    });
    socket.on("data", (d) => {
      chunks = Buffer.concat([chunks, d]);
      try {
        const json = tryParseStatusFrame(chunks);
        if (json !== null) finish(parseStatusJson(json));
      } catch {
        finish(null);
      }
    });
    // hard cap, in case the socket never connects and the idle timeout never arms
    setTimeout(() => finish(null), timeoutMs + 250).unref?.();
  });
}

/** Refreshes cached online/max/online-flag for every visible showcase mode. Never throws. */
export async function refreshNetworkShowcase(): Promise<void> {
  try {
    const modes = await prisma.networkShowcaseServer.findMany({ where: { isVisible: true } });
    await Promise.all(
      modes.map(async (m) => {
        try {
          let data: { cachedOnlinePlayers: number; cachedMaxPlayers: number; cachedOnline: boolean } | null = null;
          if (m.pingSource === "CRAFTY" && m.craftyServerId) {
            try {
              const s = await getCraftyServer(m.craftyServerId);
              data = { cachedOnlinePlayers: s.running ? s.players : 0, cachedMaxPlayers: s.maxPlayers || m.cachedMaxPlayers, cachedOnline: s.running };
            } catch {
              data = { cachedOnlinePlayers: 0, cachedMaxPlayers: m.cachedMaxPlayers, cachedOnline: false };
            }
          } else if (m.pingSource === "PING" && m.pingHost && m.pingPort) {
            const s = await pingMinecraft(m.pingHost, m.pingPort);
            data = s
              ? { cachedOnlinePlayers: s.online, cachedMaxPlayers: s.max || m.cachedMaxPlayers, cachedOnline: true }
              : { cachedOnlinePlayers: 0, cachedMaxPlayers: m.cachedMaxPlayers, cachedOnline: false };
          }
          if (data) await prisma.networkShowcaseServer.update({ where: { id: m.id }, data: { ...data, lastPingedAt: new Date() } });
        } catch (err) {
          console.error("[network-ping]", m.slug, err instanceof Error ? err.message : err);
        }
      }),
    );
  } catch (err) {
    console.error("[network-ping] refresh failed", err instanceof Error ? err.message : err);
  }
}

let lastRefresh = 0;
/** Throttled entry point for the scheduler tick (at most every ~30 s). */
export function maybeRefreshNetworkShowcase(now = Date.now()): void {
  if (now - lastRefresh < 29_000) return;
  lastRefresh = now;
  void refreshNetworkShowcase();
}
