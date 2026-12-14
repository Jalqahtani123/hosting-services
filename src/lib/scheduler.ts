import "server-only";
import { prisma } from "./prisma";
import { isDue, QATAR_OFFSET_MINUTES } from "./cron";

/** Offset used to evaluate schedules (Qatar = UTC+3). Override with SCHEDULE_UTC_OFFSET_MINUTES. */
export function scheduleOffset(): number {
  const v = Number(process.env.SCHEDULE_UTC_OFFSET_MINUTES);
  return Number.isFinite(v) && process.env.SCHEDULE_UTC_OFFSET_MINUTES !== undefined ? v : QATAR_OFFSET_MINUTES;
}
import { powerServer, sendCommand, suspendServer } from "./servers";
import { createBackup } from "./backups";
import { adjustWallet, InsufficientFundsError } from "./wallet";
import { audit } from "./audit";

const g = globalThis as unknown as { __schedulerRunning?: boolean; __schedulerStarted?: boolean };

const DAY = 24 * 60 * 60 * 1000;
export const BILLING_PERIOD_DAYS = 30;

/** Runs due scheduled tasks and processes renewals. Called every 30 s from instrumentation.ts. */
export async function runSchedulerTick(now = new Date()) {
  if (g.__schedulerRunning) return;
  g.__schedulerRunning = true;
  try {
    await runTasks(now);
    await processRenewals(now);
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

/** Auto-renews from the wallet; suspends when the wallet can't cover it. */
export async function processRenewals(now = new Date()) {
  const due = await prisma.server.findMany({
    where: { expiresAt: { lte: now }, status: { notIn: ["SUSPENDED", "TERMINATED"] }, isExternal: false, monthlyPrice: { gt: 0 } },
  });
  for (const server of due) {
    if (server.autoRenew) {
      try {
        await prisma.$transaction(async (tx) => {
          await adjustWallet(tx, {
            userId: server.ownerId,
            amount: -server.monthlyPrice,
            type: "RENEWAL",
            note: `Auto-renewal: ${server.name}`,
            serverId: server.id,
          });
          await tx.server.update({
            where: { id: server.id },
            data: { expiresAt: new Date((server.expiresAt ?? now).getTime() + BILLING_PERIOD_DAYS * DAY) },
          });
        });
        continue;
      } catch (err) {
        if (!(err instanceof InsufficientFundsError)) throw err;
      }
    }
    await suspendServer(server.id, "Payment overdue — top up your wallet and renew to reactivate");
    await audit(null, "server.suspend", { type: "server", id: server.id }, { reason: "renewal_failed" });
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
