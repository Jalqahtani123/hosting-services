/**
 * Reversible Demo Mode data. Demo plans are tagged `isDemo` so cleanup removes exactly those rows.
 * Cleanup never touches users, wallet transactions or servers; a demo plan that a real server still uses is kept
 * (and un-tagged, so it becomes a normal plan the admin can edit) instead of being deleted.
 */
import type { PrismaClient } from "@prisma/client";

export const DEMO_PLANS = [
  // Beginner: the lowest tier. 10 QAR equals the custom formula's price for 2 GB (5 QAR per GB), so the two stay consistent.
  { slug: "demo-beginner", name: "Beginner", tagline: "First server, small and cheap", price: 1000, ramGb: 2, cpuCores: 2, maxPlayers: 20, storageGb: 10, databases: 0, backupSlots: 1, features: ["2 GB RAM", "2 vCPU", "10 GB NVMe", "Up to 20 players", "1 backup slot", "No database"], highlight: false },
  { slug: "demo-starter", name: "Starter", tagline: "Friends & small survival worlds", price: 2500, ramGb: 2, cpuCores: 1, maxPlayers: 10, storageGb: 10, databases: 0, backupSlots: 1, features: ["2 GB RAM", "1 vCPU", "10 GB NVMe", "Up to 10 players", "Daily backups"], highlight: false },
  { slug: "demo-pro", name: "Pro", tagline: "Most popular for PvP and SMP", price: 6000, ramGb: 4, cpuCores: 2, maxPlayers: 40, storageGb: 25, databases: 1, backupSlots: 3, features: ["4 GB RAM", "2 vCPU", "25 GB NVMe", "Up to 40 players", "Daily backups", "Free subdomain"], highlight: true, badge: "Popular" },
  { slug: "demo-elite", name: "Elite", tagline: "Networks and heavy modpacks", price: 12000, ramGb: 8, cpuCores: 4, maxPlayers: 100, storageGb: 60, databases: 2, backupSlots: 5, features: ["8 GB RAM", "4 vCPU", "60 GB NVMe", "Up to 100 players", "Daily backups", "Priority support"], highlight: false },
];

type Log = (m: string) => void;

/** Idempotent: starter plans are added only when the plan table is empty. */
export async function seedDemo(prisma: PrismaClient, log: Log = console.log): Promise<{ plans: number }> {
  if ((await prisma.plan.count()) > 0) {
    log("[seed] Demo Mode: plans already exist, nothing added.");
    return { plans: 0 };
  }
  for (const [i, p] of DEMO_PLANS.entries()) await prisma.plan.create({ data: { ...p, isDemo: true, sortOrder: i } });
  // New installs default to "custom builder only", which would hide the starter plans from customers: show both.
  await prisma.customPlanConfig.upsert({ where: { id: "default" }, update: { packageMode: "PACKAGES_AND_SLIDER" }, create: { id: "default", packageMode: "PACKAGES_AND_SLIDER" } });
  log(`[seed] Demo Mode: ${DEMO_PLANS.length} starter plans created (tagged as demo).`);
  return { plans: DEMO_PLANS.length };
}

export type DemoCleanup = { removed: number; kept: number };

/** Removes plans tagged as demo. Plans still referenced by a server are kept and become normal plans. */
export async function cleanupDemo(prisma: PrismaClient, log: Log = console.log): Promise<DemoCleanup> {
  const plans = await prisma.plan.findMany({ where: { isDemo: true }, select: { id: true, _count: { select: { servers: true } } } });
  const unused = plans.filter((p) => p._count.servers === 0).map((p) => p.id);
  const used = plans.filter((p) => p._count.servers > 0).map((p) => p.id);
  if (unused.length) await prisma.plan.deleteMany({ where: { id: { in: unused } } });
  if (used.length) await prisma.plan.updateMany({ where: { id: { in: used } }, data: { isDemo: false } });
  if (plans.length) log(`[seed] Demo Mode off: ${unused.length} demo plan(s) removed, ${used.length} kept because customers use them.`);
  return { removed: unused.length, kept: used.length };
}

/** Rewrites (or appends) KEY=value in .env text, keeping every other line untouched. */
export function withEnvVar(content: string, key: string, value: string): string {
  const re = new RegExp(`^${key}=.*$`, "m");
  if (re.test(content)) return content.replace(re, `${key}=${value}`);
  return `${content}${content === "" || content.endsWith("\n") ? "" : "\n"}${key}=${value}\n`;
}
