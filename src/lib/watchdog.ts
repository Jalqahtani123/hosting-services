import "server-only";
import { prisma } from "./prisma";
import { getProvisioner } from "./provisioner";
import { loadServer, powerServer } from "./servers";
import { detectOom } from "./crash-diagnosis";
import { buildCrashDetail, OOM_KILLED_LINE } from "./crash-detail";
import { notifyUser } from "./notify";
import { notifyDiscord } from "./discord";
import { audit } from "./audit";
import type { Telemetry } from "./provisioner/types";
import { recordTelemetry } from "./telemetry-history";

const MAX_RESTARTS = 3;
const WINDOW_MS = 10 * 60_000;

/**
 * Crash & out-of-memory watchdog. Runs every scheduler tick for servers the owner wants running
 * (desiredRunning) and restarts them after unexpected crashes — at most 3 times in 10 minutes.
 * Returns the telemetry it gathered so alerts / the public directory can reuse it.
 */
export async function runWatchdog(now = new Date()): Promise<Map<string, Telemetry>> {
  const seen = new Map<string, Telemetry>();
  const servers = await prisma.server.findMany({
    where: { desiredRunning: true, status: { notIn: ["SUSPENDED", "TERMINATED", "ARCHIVED", "INSTALLING"] }, provisioner: { in: ["MOCK", "DOCKER", "PTERODACTYL"] } },
  });
  for (const s of servers) {
    let t: Telemetry;
    try {
      const full = await loadServer(s.id);
      t = await getProvisioner(full.provisioner).telemetry(full);
    } catch {
      continue;
    }
    seen.set(s.id, t);
    recordTelemetry(s.id, t);
    const justStarted = s.lastStartedAt && now.getTime() - s.lastStartedAt.getTime() < 90_000;
    const crashed = t.status === "CRASHED" || (t.status === "STOPPED" && !justStarted);
    if (!crashed) continue;

    const full = await loadServer(s.id);
    const logs = await getProvisioner(full.provisioner).logs(full, now.getTime() - WINDOW_MS).catch(() => []);
    const texts = logs.map((l) => l.text);
    // the runtime can report an out-of-memory kill that never reaches the console
    if (t.oomKilled) texts.push(OOM_KILLED_LINE);
    const errorLine = [...logs].reverse().find((l) => l.level === "error")?.text ?? null;
    // the stored detail is redacted and tagged with the diagnoser's best finding (see crash-detail.ts); nothing raw is stored
    const { detail, best } = buildCrashDetail(texts, errorLine);
    const kind = detectOom(texts) || t.oomKilled || (best?.id === "oom-killed" && best.severity === "bad") ? "OOM" : "CRASH";
    const recent = await prisma.crashEvent.count({ where: { serverId: s.id, restarted: true, createdAt: { gte: new Date(now.getTime() - WINDOW_MS) } } });

    if (recent >= MAX_RESTARTS) {
      await prisma.crashEvent.create({ data: { serverId: s.id, kind, detail, restarted: false } });
      await prisma.server.update({ where: { id: s.id }, data: { desiredRunning: false, status: "CRASHED" } });
      await notifyUser(s.ownerId, {
        title: `🛑 ${s.name} keeps crashing, auto-restart paused`,
        body: `It crashed ${MAX_RESTARTS + 1} times in 10 minutes${kind === "OOM" ? " (out of memory)" : ""}. Open the console to see the error, fix it, then press Start.`,
        level: "danger",
        link: `/dashboard/servers/${s.id}?tool=console`,
        serverId: s.id,
      });
      void notifyDiscord("billing", "🛑 Crash loop", `**${s.name}** crashed ${MAX_RESTARTS + 1}× in 10 min (${kind}). Auto-restart paused.`);
      continue;
    }
    await prisma.crashEvent.create({ data: { serverId: s.id, kind, detail, restarted: true } });
    try {
      await powerServer(s.id, "start");
      await audit(null, "server.tool", { type: "server", id: s.id }, { watchdog: "restart", kind });
      if (kind === "OOM") {
        await notifyUser(s.ownerId, {
          title: `⚠️ ${s.name} ran out of memory and was restarted`,
          body: "Java ran out of RAM. Open the Lag Profiler for tips, or upgrade RAM if it keeps happening.",
          level: "warning",
          link: `/dashboard/servers/${s.id}?tool=console`,
          serverId: s.id,
          email: false,
        });
      }
    } catch (err) {
      console.error("[watchdog] restart failed", err);
    }
  }
  return seen;
}
