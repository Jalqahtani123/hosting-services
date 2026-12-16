import "server-only";
import { prisma } from "./prisma";
import { notifyUser } from "./notify";
import { evaluateAlert } from "./alert-rules";
import type { Telemetry } from "./provisioner/types";

const g = globalThis as unknown as { __alertStreak?: Map<string, number>; __dirSample?: number };

/**
 * Uses the watchdog's telemetry to (1) remember player counts for the public /servers directory and
 * (2) warn owners about high RAM or low TPS — only after 2 bad checks in a row, at most once an hour.
 */
export async function runAfterTelemetry(telemetry: Map<string, Telemetry>, now = new Date()) {
  if (!telemetry.size) return;
  const settings = await prisma.siteSettings.findUnique({ where: { id: "default" } });
  if (!settings) return;
  const streak = (g.__alertStreak ??= new Map());
  const sampleDirectory = !g.__dirSample || now.getTime() - g.__dirSample > 60_000;
  if (sampleDirectory) g.__dirSample = now.getTime();

  for (const [serverId, t] of telemetry) {
    if (sampleDirectory && t.status === "RUNNING") {
      await prisma.server.update({ where: { id: serverId }, data: { lastPlayers: t.players, lastMaxPlayers: t.maxPlayers || null, lastSeenOnlineAt: now } });
    }
    if (t.status !== "RUNNING") {
      streak.delete(serverId);
      continue;
    }
    const { ramPct, lowTps, highRam } = evaluateAlert({ memoryMb: t.memoryMb, memoryLimitMb: t.memoryLimitMb, tps: t.tps, players: t.players, alertRamPercent: settings.alertRamPercent, alertTpsBelow: settings.alertTpsBelow });
    if (!lowTps && !highRam) {
      streak.delete(serverId);
      continue;
    }
    const n = (streak.get(serverId) ?? 0) + 1;
    streak.set(serverId, n);
    if (n < 2) continue;
    const server = await prisma.server.findUnique({ where: { id: serverId } });
    if (!server || (server.lastAlertAt && now.getTime() - server.lastAlertAt.getTime() < 3600_000)) continue;
    // One open warning per server: while the owner hasn't read the last one, don't stack another.
    const open = await prisma.notification.count({ where: { serverId, userId: server.ownerId, level: "warning", readAt: null, link: { contains: "tool=profiler" } } });
    if (open > 0) continue;
    await prisma.server.update({ where: { id: serverId }, data: { lastAlertAt: now } });
    const what = [highRam && `RAM is ${ramPct.toFixed(0)}% full`, lowTps && `TPS dropped to ${t.tps!.toFixed(1)}`].filter(Boolean).join(" and ");
    await notifyUser(server.ownerId, {
      title: `⚠️ ${server.name}: ${what}`,
      body: "Players may notice lag. Open the Lag Profiler for plain-English fixes.",
      level: "warning",
      link: `/dashboard/servers/${serverId}?tool=profiler`,
      serverId,
      email: false,
    });
  }
}
