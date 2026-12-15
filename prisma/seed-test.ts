/**
 * TEST-ONLY fixtures for the Playwright suites (`npm run db:seed:test`). Never run by `db:seed`,
 * `prisma migrate deploy` or the container entrypoint, and refuses NODE_ENV=production.
 * Runs the production seed first, then adds demo accounts, servers, tickets and a wallet ledger.
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { seedProduction, provisionerFromEnv } from "./seed-core";
import { ALL_PERMISSIONS } from "../src/lib/rbac-types";
import { BUILTIN_LIBRARY } from "../src/lib/catalog";

if (process.env.NODE_ENV === "production" && process.env.ALLOW_TEST_SEED !== "true") {
  console.error("[seed-test] Refusing to load demo fixtures with NODE_ENV=production.");
  process.exit(1);
}

const prisma = new PrismaClient();
const q = (major: number) => Math.round(major * 100);

async function main() {
  await seedProduction(prisma, () => undefined);
  if (await prisma.user.findUnique({ where: { email: "player@example.com" } })) {
    console.log("[seed-test] Fixtures already present.");
    return;
  }
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" } });
  const node = await prisma.node.findFirstOrThrow({ orderBy: { sortOrder: "asc" } });

  const plans = [
    { slug: "starter", name: "Starter", tagline: "Perfect for friends & small SMPs", price: q(25), ramGb: 2, cpuCores: 1, storageGb: 15, databases: 0, backupSlots: 1, badge: null, features: ["Up to 10 players", "Paper / Vanilla / Fabric", "Daily backups"] },
    { slug: "survival", name: "Survival", tagline: "Our most popular community plan", price: q(45), ramGb: 4, cpuCores: 2, storageGb: 30, databases: 1, backupSlots: 3, badge: "Most Popular", highlight: true, features: ["Up to 30 players", "All server software"] },
    { slug: "pvp-pro", name: "PvP Pro", tagline: "High-clock CPU for Crystal & Mace PvP", price: q(65), ramGb: 6, cpuCores: 3, storageGb: 50, databases: 2, backupSlots: 5, badge: null, features: ["Up to 60 players"] },
  ];
  const createdPlans = [];
  for (const [i, p] of plans.entries()) createdPlans.push(await prisma.plan.create({ data: { ...p, sortOrder: i } }));
  await prisma.planAddon.createMany({
    data: [
      { slug: "custom-subdomain", kind: "CUSTOM_SUBDOMAIN", name: "Custom Subdomain", description: "yourname.driftpvp.fun instead of a numeric IP", price: q(3), sortOrder: 0 },
      { slug: "extra-backups", kind: "EXTRA_BACKUPS", name: "Extra Backups (+3 slots)", description: "Three additional backup slots", price: q(5), sortOrder: 1 },
    ],
    skipDuplicates: true,
  });
  await prisma.promoCode.createMany({
    data: [
      { code: "LAUNCH20", type: "PERCENT", value: 20, maxUses: 100, expiresAt: new Date(Date.now() + 60 * 86_400_000) },
      { code: "WELCOME10", type: "FIXED", value: q(10), maxUses: 50 },
    ],
    skipDuplicates: true,
  });
  if (!(await prisma.serverPreset.findUnique({ where: { slug: "velocity-proxy" } }))) {
    const luck = BUILTIN_LIBRARY.find((i) => i.id === "lib_luckperms")!;
    await prisma.serverPreset.create({ data: { slug: "velocity-proxy", name: "Velocity Proxy", icon: "🛰️", description: "Velocity proxy to link your servers", software: "VELOCITY", version: "3.4.0", recommendedRamGb: 2, javaVersion: 21, items: [{ ...luck, id: "lib_luckperms_t" }], properties: {}, sortOrder: 9 } });
  }
  const pvpPreset = await prisma.serverPreset.findUniqueOrThrow({ where: { slug: "crystal-mace-pvp" } });
  const proxyPreset = await prisma.serverPreset.findUniqueOrThrow({ where: { slug: "velocity-proxy" } });

  await prisma.user.create({
    data: { email: "staff@example.com", name: "Support Staff", role: "STAFF", staffTitle: "Support & Server Specialist", staffPermissions: { ...ALL_PERMISSIONS, presetName: "CUSTOM" }, createdByAdminId: admin.id, passwordHash: await bcrypt.hash("Staff123!", 12) },
  });
  const demo = await prisma.user.create({
    data: { email: "player@example.com", name: "Demo Player", passwordHash: await bcrypt.hash("Player123!", 12), discordUsername: "demoplayer" },
  });
  const group = await prisma.serverGroup.create({ data: { userId: demo.id, name: "Production Network", color: "#22c55e", sortOrder: 0 } });
  await prisma.serverGroup.create({ data: { userId: demo.id, name: "Testing", color: "#f59e0b", sortOrder: 1 } });
  const in30 = new Date(Date.now() + 30 * 86_400_000);
  const kind = provisionerFromEnv() === "CRAFTY" ? "MOCK" : provisionerFromEnv();

  const practice = await prisma.server.create({
    data: {
      name: "DriftPVP Practice", ownerId: demo.id, nodeId: node.id, groupId: group.id, planId: createdPlans[2].id, presetId: pvpPreset.id,
      status: "STOPPED", software: "PAPER", version: "1.21.11", ramGb: 6, cpuCores: 3, storageGb: 50, databases: 2, backupSlots: 5,
      numericIp: node.publicIp, port: node.portRangeFrom, bedrockPort: node.bedrockPortFrom, subdomain: "practice", provisioner: kind,
      jvmPreset: "ZGC", monthlyPrice: q(68), expiresAt: in30, startupDirty: true,
    },
  });
  await prisma.server.create({
    data: {
      name: "Lobby Proxy", ownerId: demo.id, nodeId: node.id, groupId: group.id, planId: createdPlans[0].id, presetId: proxyPreset.id,
      status: "STOPPED", software: "VELOCITY", version: "3.4.0", ramGb: 2, cpuCores: 1, storageGb: 15, backupSlots: 1,
      numericIp: node.publicIp, port: node.portRangeFrom + 1, bedrockPort: node.bedrockPortFrom + 1, provisioner: kind, monthlyPrice: q(25), expiresAt: in30, startupDirty: true,
    },
  });
  await prisma.server.create({
    data: {
      name: "Legacy Factions (external)", ownerId: demo.id, status: "RUNNING", software: "PAPER", version: "1.8.9", ramGb: 4, cpuCores: 2, storageGb: 40,
      numericIp: "51.89.10.42", port: 25565, provisioner: "EXTERNAL", isExternal: true, countsTowardPool: false, monthlyPrice: 0,
    },
  });

  let balance = 0;
  const ledger = [
    { type: "DEPOSIT" as const, amount: q(150), note: "Received transfer via Discord ticket #101", actorId: admin.id },
    { type: "SERVER_PURCHASE" as const, amount: -q(68), note: "Order: DriftPVP Practice (PvP Pro + subdomain)", serverId: practice.id },
    { type: "SERVER_PURCHASE" as const, amount: -q(25), note: "Order: Lobby Proxy (Starter)" },
    { type: "ADMIN_ADJUSTMENT" as const, amount: q(43), note: "Welcome bonus credit", actorId: admin.id },
  ];
  for (const [i, t] of ledger.entries()) {
    balance += t.amount;
    await prisma.walletTransaction.create({ data: { userId: demo.id, ...t, balanceAfter: balance, createdAt: new Date(Date.now() - (ledger.length - i) * 86_400_000) } });
  }
  await prisma.user.update({ where: { id: demo.id }, data: { walletBalance: balance } });
  const ticket = await prisma.ticket.create({ data: { userId: demo.id, subject: "Top-up request: 100 QAR", category: "TOPUP", status: "OPEN", topUpAmount: q(100) } });
  await prisma.ticketMessage.create({ data: { ticketId: ticket.id, authorId: demo.id, body: "Hi! I just sent 100 QAR by bank transfer, reference player@example.com. Thanks!" } });
  await prisma.scheduledTask.create({ data: { serverId: practice.id, name: "Nightly restart (05:00 Qatar)", cron: "0 5 * * *", action: "RESTART" } });
  console.log("[seed-test] Fixtures ready: admin@example.com / ChangeMe123!, staff@example.com / Staff123!, player@example.com / Player123!");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
