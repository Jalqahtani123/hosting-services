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

const g = globalThis as unknown as { __schedulerRunning?: boolean; __schedulerStarted?: boolean };

export { BILLING_PERIOD_DAYS } from "./lifecycle";

/** Runs due scheduled tasks, renewals, grace-period reminders and deletions. Called every 30 s from instrumentation.ts. */
export async function runSchedulerTick(now = new Date()) {
  if (g.__schedulerRunning) return;
  g.__schedulerRunning = true;
  try {
    await runTasks(now);
    await runLifecycle(now);
  } catch (err) {
    console.error("[scheduler] tick failed", err);
  } finally {
    g.__schedulerRunning = false;
  }
}

async function runTasks(now: Date) {
  const tasks = await prisma.scheduledTask.findMany({
    where: { enabled: true, server: { status: { notIn: ["SUSPENDED", "TERMINATED", "INSTALLING"] } } },
    include: { server: true },
  });
  for (const task of tasks) {
    if (!isDue(task.cron, task.lastRunAt, now, scheduleOffset())) continue;
    let result = "ok";
    try {
      switch (task.action) {
        case "RESTART":
          await powerServer(task.serverId, "restart");
          break;
        case "START":
          await powerServer(task.serverId, "start");
          break;
        case "STOP":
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
