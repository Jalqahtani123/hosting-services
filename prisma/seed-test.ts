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
  // The production seed has no default owner credentials; the test fixtures bring their own.
  process.env.ADMIN_EMAIL ||= "admin@example.com";
  process.env.ADMIN_PASSWORD ||= "ChangeMe123!";
  await seedProduction(prisma, () => undefined);
  if (await prisma.user.findUnique({ where: { email: "player@example.com" } })) {
    console.log("[seed-test] Fixtures already present.");
    return;
  }
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" } });
  const node = await prisma.node.findFirstOrThrow({ orderBy: { sortOrder: "asc" } });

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
    data: { email: "staff@example.com", name: "Support Staff", role: "STAFF", serverAccessMode: "ALL", staffTitle: "Support & Server Specialist", staffPermissions: { ...ALL_PERMISSIONS, presetName: "CUSTOM" }, createdByAdminId: admin.id, passwordHash: await bcrypt.hash("Staff123!", 12) },
  });
  const demo = await prisma.user.create({
    data: { email: "player@example.com", name: "Demo Player", passwordHash: await bcrypt.hash("Player123!", 12), discordUsername: "demoplayer" },
  });
  const group = await prisma.serverGroup.create({ data: { userId: demo.id, name: "Production Network", color: "#22c55e", sortOrder: 0 } });
  await prisma.serverGroup.create({ data: { userId: demo.id, name: "Testing", color: "#f59e0b", sortOrder: 1 } });
  const in30 = new Date(Date.now() + 30 * 86_400_000);
  // Docker is now the default mode; demo fixtures stay simulated (MOCK) unless a backend was chosen explicitly, so the e2e
  // suite keeps working until it gets a fake Docker engine.
  // QA_REAL_NODE=1 (scripts/qa-reset.sh): the node stays a real DOCKER node and only the demo fixture servers are simulated.
  const kind = process.env.QA_REAL_NODE === "1" || !process.env.PROVISIONER_MODE || provisionerFromEnv() === "CRAFTY" ? "MOCK" : provisionerFromEnv();

  const practice = await prisma.server.create({
    data: {
      name: "DriftPVP Practice", ownerId: demo.id, nodeId: node.id, groupId: group.id, presetId: pvpPreset.id,
      status: "STOPPED", software: "PAPER", version: "1.21.11", ramGb: 6, cpuCores: 3, storageGb: 50, databases: 2, backupSlots: 5,
      numericIp: node.publicIp, port: node.portRangeFrom, bedrockPort: node.bedrockPortFrom, subdomain: "practice", provisioner: kind,
      jvmPreset: "ZGC", monthlyPrice: q(68), expiresAt: in30, startupDirty: true,
    },
  });
  await prisma.server.create({
    data: {
      name: "Lobby Proxy", ownerId: demo.id, nodeId: node.id, groupId: group.id, presetId: proxyPreset.id,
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
    { type: "DEPOSIT" as const, amount: q(150), note: "Online top-up (NAPS / Visa / Mastercard via SkipCash)", reference: "SKIPCASH:seed-demo-1" },
    { type: "SERVER_PURCHASE" as const, amount: -q(68), note: "Order: DriftPVP Practice (PvP Pro + subdomain)", serverId: practice.id },
    { type: "SERVER_PURCHASE" as const, amount: -q(25), note: "Order: Lobby Proxy (Starter)" },
    { type: "ADMIN_ADJUSTMENT" as const, amount: q(43), note: "Welcome bonus credit", actorId: admin.id },
  ];
  for (const [i, t] of ledger.entries()) {
    balance += t.amount;
    await prisma.walletTransaction.create({ data: { userId: demo.id, ...t, balanceAfter: balance, createdAt: new Date(Date.now() - (ledger.length - i) * 86_400_000) } });
  }
  await prisma.user.update({ where: { id: demo.id }, data: { walletBalance: balance } });
  const ticket = await prisma.ticket.create({ data: { userId: demo.id, subject: "Billing question: wallet receipt", category: "BILLING", status: "OPEN" } });
  await prisma.ticketMessage.create({ data: { ticketId: ticket.id, authorId: demo.id, body: "Hi! Could you tell me where I can download the receipt for my last wallet top-up? Thanks!" } });
  await prisma.scheduledTask.create({ data: { serverId: practice.id, name: "Nightly restart (05:00 Qatar)", cron: "0 5 * * *", action: "RESTART" } });
  console.log("[seed-test] Fixtures ready: admin@example.com / ChangeMe123!, staff@example.com / Staff123!, player@example.com / Player123!");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
