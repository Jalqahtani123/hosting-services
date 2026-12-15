import "server-only";
import { prisma } from "./prisma";
import { isDue, QATAR_OFFSET_MINUTES } from "./cron";

/** Offset used to evaluate schedules (Qatar = UTC+3). Override with SCHEDULE_UTC_OFFSET_MINUTES. */
export function scheduleOffset(): number {
  const v = Number(process.env.SCHEDULE_UTC_OFFSET_MINUTES);
  return Number.isFinite(v) && process.env.SCHEDULE_UTC_OFFSET_MINUTES !== undefined ? v : QATAR_OFFSET_MINUTES;
}
import { powerServer, sendCommand } from "./servers";
import { createBackup } from "./backups";
import { runLifecycle } from "./lifecycle";
import { runWatchdog } from "./watchdog";
import { sampleUptime } from "./uptime";
import { sweepDiscordRoles } from "./discord-roles";
import { syncOffsite } from "./offsite";
import { runAfterTelemetry } from "./alerts";
import { retryStalePendingDns } from "./dns";
import { maybeRefreshNetworkShowcase } from "./network-ping";
import { heartbeat, shutdownsPaused } from "./downtime-guard";

const g = globalThis as unknown as { __schedulerRunning?: boolean; __schedulerStarted?: boolean; __policiesEnsured?: boolean };

export { BILLING_PERIOD_DAYS } from "./lifecycle";

/** Runs due scheduled tasks, renewals, grace-period reminders and deletions. Called every 30 s from instrumentation.ts. */
export async function runSchedulerTick(now = new Date()) {
  if (g.__schedulerRunning) return;
  g.__schedulerRunning = true;
  try {
    // Beat first: if the last beat is old, the website was offline and automatic shutdowns pause for the grace window.
    heartbeat(now.getTime());
    if (!g.__policiesEnsured && process.env.PROVISIONER_MODE !== "mock" && process.env.PROVISIONER_MODE !== "pterodactyl") {
      g.__policiesEnsured = true;
      void import("./provisioner/docker")
        .then((m) => m.ensureRestartPolicies())
        .then((n) => n && console.info(`[scheduler] set restart policy unless-stopped on ${n} server container(s)`))
        .catch((err) => console.error("[scheduler] restart policy sync skipped", err instanceof Error ? err.message : err));
    }
    await runTasks(now);
    await runLifecycle(now);
    const telemetry = await runWatchdog(now);
    await sampleUptime(now);
    await runAfterTelemetry(telemetry, now);
    await sweepDiscordRoles(now.getTime());
    await retryStalePendingDns(now.getTime()).catch((err) => console.error("[scheduler] DNS retry failed", err));
    void syncOffsite(now.getTime());
    maybeRefreshNetworkShowcase(now.getTime());
  } catch (err) {
    console.error("[scheduler] tick failed", err);
  } finally {
    g.__schedulerRunning = false;
  }
}

async function runTasks(now: Date) {
  const tasks = await prisma.scheduledTask.findMany({
    where: { enabled: true, server: { status: { notIn: ["SUSPENDED", "TERMINATED", "ARCHIVED", "INSTALLING"] } } },
    include: { server: true },
  });
  for (const task of tasks) {
    if (!isDue(task.cron, task.lastRunAt, now, scheduleOffset())) continue;
    let result = "ok";
    try {
      switch (task.action) {
        case "RESTART":
          if (task.payload?.includes('"warn10s":true')) {
            // final 10-second warning, then restart without blocking the scheduler tick
            await sendCommand(task.serverId, "say ⚠ Server restarting in 10 seconds!").catch(() => undefined);
            setTimeout(() => void powerServer(task.serverId, "restart").catch((e) => console.error("[scheduler] restart", e)), 10_000);
            result = "ok (restart after 10 s warning)";
          } else await powerServer(task.serverId, "restart");
          break;
        case "START":
          await powerServer(task.serverId, "start");
          break;
        case "STOP":
          // after a website outage nothing is switched off automatically until the grace window has passed
          if (shutdownsPaused(now.getTime())) continue;
          await powerServer(task.serverId, "stop");
          break;
        case "COMMAND":
          for (const cmd of (task.payload ?? "").split("\n").map((c) => c.trim()).filter(Boolean)) await sendCommand(task.serverId, cmd);
          break;
        case "BACKUP":
          await createBackup(task.server, `Scheduled: ${task.name}`);
          break;
      }
    } catch (err) {
      result = err instanceof Error ? err.message : "failed";
    }
    await prisma.scheduledTask.update({ where: { id: task.id }, data: { lastRunAt: now, lastResult: result.slice(0, 250) } });
  }
}

export function startScheduler() {
  if (g.__schedulerStarted) return;
  g.__schedulerStarted = true;
  const tick = () => void runSchedulerTick();
  setTimeout(tick, 10_000);
  setInterval(tick, 30_000);
  console.info("[scheduler] started (30 s interval)");
}
