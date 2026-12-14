import "server-only";
import { prisma } from "./prisma";
import { dockerPing } from "./provisioner/docker";

const g = globalThis as unknown as { __uptimeMinute?: number };

/** Qatar calendar day (UTC+3, no DST) as a DATE value. */
export function qatarDay(now: Date): Date {
  const d = new Date(now.getTime() + 3 * 3600_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Once a minute: is each node serving? (ONLINE status, and for Docker nodes the engine answers.) */
export async function sampleUptime(now = new Date()) {
  const minute = Math.floor(now.getTime() / 60_000);
  if (g.__uptimeMinute === minute) return;
  g.__uptimeMinute = minute;
  const nodes = await prisma.node.findMany();
  const day = qatarDay(now);
  const docker = nodes.some((n) => n.provisioner === "DOCKER") ? await dockerPing() : true;
  for (const n of nodes) {
    const up = n.status === "ONLINE" && (n.provisioner !== "DOCKER" || docker);
    await prisma.uptimeDay.upsert({
      where: { nodeId_day: { nodeId: n.id, day } },
      update: { totalMinutes: { increment: 1 }, upMinutes: { increment: up ? 1 : 0 } },
      create: { nodeId: n.id, day, totalMinutes: 1, upMinutes: up ? 1 : 0 },
    });
  }
}
