/* Seeds a fresh database. Safe to run on every container start: exits if any user exists. */
import { PrismaClient, type ProvisionerKind } from "@prisma/client";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { defaultHomepageSections } from "../src/lib/sections";
import { BUILTIN_LIBRARY } from "../src/lib/catalog";

const prisma = new PrismaClient();

const q = (major: number) => Math.round(major * 100); // QAR → minor units

function provisionerFromEnv(): ProvisionerKind {
  const m = (process.env.PROVISIONER_MODE ?? "mock").toLowerCase();
  return m === "docker" ? "DOCKER" : m === "pterodactyl" || m === "pelican" ? "PTERODACTYL" : "MOCK";
}

const lib = (id: string) => {
  const item = BUILTIN_LIBRARY.find((i) => i.id === id);
  if (!item) throw new Error(`missing library item ${id}`);
  return { ...item, id: `${id}_${Math.random().toString(36).slice(2, 7)}` };
};

async function main() {
  const users = await prisma.user.count();
  if (users > 0 && process.env.FORCE_SEED !== "true") {
    console.log("[seed] Database already initialised — skipping.");
    return;
  }

  console.log("[seed] Seeding initial data…");

  await prisma.siteSettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      brandName: process.env.BRAND_NAME ?? "DriftPVP Hosting",
      currency: "QAR",
      domainSuffix: process.env.DOMAIN_SUFFIX ?? "driftpvp.fun",
      discordInviteUrl: "https://discord.gg/your-invite",
      primaryColor: "#22c55e",
      accentColor: "#6366f1",
      maxSlots: 10,
      maxRamGb: 24,
      homepageSections: defaultHomepageSections() as unknown as object,
      topUpInstructions:
        "1. Click **Open Top-Up Ticket** and enter the amount you want to add.\n2. Send the payment via bank transfer to **QNB 0000-0000-0000** (reference: your email) or pay in our Discord ticket.\n3. Staff will credit your wallet within a few hours — you'll see it in your transaction history.",
    },
  });

  const localNode = await prisma.node.create({
    data: {
      name: "ZimaOS Local",
      region: "Doha, Qatar",
      flag: "🇶🇦",
      publicIp: process.env.PUBLIC_IP ?? "204.40.203.20",
      provisioner: provisionerFromEnv(),
      maxSlots: 10,
      maxRamGb: 24,
      portRangeFrom: Number(process.env.PORT_RANGE_START ?? 25565),
      portRangeTo: Number(process.env.PORT_RANGE_END ?? 25600),
      status: "ONLINE",
      sortOrder: 0,
    },
  });
  await prisma.node.create({
    data: {
      name: "Lusail Pterodactyl",
      region: "Lusail, Qatar",
      flag: "🇶🇦",
      publicIp: "37.210.10.20",
      provisioner: "PTERODACTYL",
      externalRef: "1",
      maxSlots: 20,
      maxRamGb: 64,
      status: "MAINTENANCE",
      sortOrder: 1,
    },
  });

  const plans = [
    { slug: "starter", name: "Starter", tagline: "Perfect for friends & small SMPs", price: q(25), ramGb: 2, cpuCores: 1, storageGb: 15, databases: 0, backupSlots: 1, badge: null, features: ["Up to 10 players", "Paper / Vanilla / Fabric", "Daily backups", "DDoS protection"] },
    { slug: "survival", name: "Survival", tagline: "Our most popular community plan", price: q(45), ramGb: 4, cpuCores: 2, storageGb: 30, databases: 1, backupSlots: 3, badge: "Most Popular", highlight: true, features: ["Up to 30 players", "All server software", "1 MySQL database", "3 backup slots", "Free numeric IP"] },
    { slug: "pvp-pro", name: "PvP Pro", tagline: "High-clock CPU for Crystal & Mace PvP", price: q(65), ramGb: 6, cpuCores: 3, storageGb: 50, databases: 2, backupSlots: 5, badge: null, features: ["Up to 60 players", "Priority CPU scheduling", "2 MySQL databases", "5 backup slots", "Generational ZGC ready"] },
    { slug: "network", name: "Network", tagline: "Proxies, minigames and big modpacks", price: q(85), ramGb: 8, cpuCores: 4, storageGb: 80, databases: 3, backupSlots: 7, badge: "Best Value", features: ["Unlimited players", "Velocity proxy support", "3 MySQL databases", "7 backup slots", "Free custom subdomain"] },
  ];
  const createdPlans = [];
  for (const [i, p] of plans.entries()) createdPlans.push(await prisma.plan.create({ data: { ...p, sortOrder: i } }));

  await prisma.planAddon.createMany({
    data: [
      { slug: "custom-subdomain", kind: "CUSTOM_SUBDOMAIN", name: "Custom Subdomain", description: "yourname.driftpvp.fun instead of a numeric IP", price: q(3), sortOrder: 0 },
      { slug: "dedicated-ip", kind: "DEDICATED_IP", name: "Dedicated IP", description: "Your own IPv4 on port 25565", price: q(15), sortOrder: 1 },
      { slug: "extra-backups", kind: "EXTRA_BACKUPS", name: "Extra Backups (+3 slots)", description: "Three additional backup slots", price: q(5), sortOrder: 2 },
    ],
  });

  const presets = [
    { slug: "paper-survival", name: "Paper Survival", icon: "🌲", description: "Optimised Paper with essentials & permissions", software: "PAPER" as const, version: "1.21.11", recommendedRamGb: 4, javaVersion: 21, items: [lib("lib_luckperms"), lib("lib_essentialsx"), lib("lib_chunky"), lib("lib_cfg_paper_perf")], properties: { difficulty: "normal", "view-distance": 10 } },
    { slug: "crystal-mace-pvp", name: "Crystal / Mace PvP", icon: "⚔️", description: "Hard difficulty, no spawn protection, ViaVersion for all clients", software: "PAPER" as const, version: "1.21.11", recommendedRamGb: 6, javaVersion: 21, items: [lib("lib_viaversion"), lib("lib_viabackwards"), lib("lib_luckperms"), lib("lib_cfg_pvp")], properties: { pvp: true, difficulty: "hard", "spawn-protection": 0 } },
    { slug: "lifesteal-smp", name: "Lifesteal SMP", icon: "❤️", description: "Lifesteal-ready Purpur with Bedrock crossplay", software: "PURPUR" as const, version: "1.21.11", recommendedRamGb: 6, javaVersion: 21, items: [lib("lib_luckperms"), lib("lib_essentialsx"), lib("lib_geyser"), lib("lib_floodgate")], properties: { difficulty: "hard", hardcore: false } },
    { slug: "modded-forge", name: "Modded Forge", icon: "🧪", description: "Forge 1.20.1 ready for your modpack", software: "FORGE" as const, version: "1.20.1", recommendedRamGb: 8, javaVersion: 17, items: [], properties: { "allow-flight": true } },
    { slug: "velocity-proxy", name: "Velocity Proxy", icon: "🛰️", description: "Velocity proxy to link your servers into a network", software: "VELOCITY" as const, version: "3.4.0", recommendedRamGb: 2, javaVersion: 21, items: [lib("lib_luckperms")], properties: {} },
    { slug: "fabric-optimization", name: "Fabric Optimization", icon: "⚡", description: "Fabric with Lithium, FerriteCore & Krypton for maximum TPS", software: "FABRIC" as const, version: "1.21.11", recommendedRamGb: 4, javaVersion: 21, items: [lib("lib_fabric_api"), lib("lib_lithium"), lib("lib_ferritecore"), lib("lib_krypton")], properties: {} },
  ];
  const createdPresets = [];
  for (const [i, p] of presets.entries()) createdPresets.push(await prisma.serverPreset.create({ data: { ...p, sortOrder: i } }));

  await prisma.promoCode.createMany({
    data: [
      { code: "LAUNCH20", type: "PERCENT", value: 20, maxUses: 100, expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 60) },
      { code: "WELCOME10", type: "FIXED", value: q(10), maxUses: 50 },
    ],
  });

  const adminEmail = (process.env.ADMIN_EMAIL ?? "admin@example.com").toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD ?? "ChangeMe123!";
  const admin = await prisma.user.create({
    data: { email: adminEmail, name: "Administrator", role: "ADMIN", passwordHash: await bcrypt.hash(adminPassword, 12), emailVerified: new Date() },
  });
  // Demo accounts get well-known passwords only when SEED_DEMO=true (local testing).
  // Otherwise they own the sample servers but cannot be signed into.
  const demoLogins = process.env.SEED_DEMO === "true";
  const demoPassword = (pw: string) => bcrypt.hash(demoLogins ? pw : crypto.randomBytes(24).toString("hex"), 12);
  await prisma.user.create({
    data: { email: "staff@example.com", name: "Support Staff", role: "STAFF", passwordHash: await demoPassword("Staff123!") },
  });

  // Demo customer with a consistent wallet ledger
  const demo = await prisma.user.create({
    data: { email: "player@example.com", name: "Demo Player", passwordHash: await demoPassword("Player123!"), discordUsername: "demoplayer" },
  });
  const group = await prisma.serverGroup.create({ data: { userId: demo.id, name: "Production Network", color: "#22c55e", sortOrder: 0 } });
  await prisma.serverGroup.create({ data: { userId: demo.id, name: "Testing", color: "#f59e0b", sortOrder: 1 } });

  const in30 = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30);
  const kind = provisionerFromEnv();
  const practice = await prisma.server.create({
    data: {
      name: "DriftPVP Practice",
      ownerId: demo.id,
      nodeId: localNode.id,
      groupId: group.id,
      planId: createdPlans[2].id,
      presetId: createdPresets[1].id,
      status: "STOPPED",
      software: "PAPER",
      version: "1.21.11",
      ramGb: 6,
      cpuCores: 3,
      storageGb: 50,
      databases: 2,
      backupSlots: 5,
      numericIp: localNode.publicIp,
      port: 25565,
      bedrockPort: Number(process.env.BEDROCK_PORT_RANGE_START ?? 19132),
      subdomain: "practice",
      provisioner: kind,
      jvmPreset: "ZGC",
      monthlyPrice: q(68),
      expiresAt: in30,
      startupDirty: true,
    },
  });
  await prisma.server.create({
    data: {
      name: "Lobby Proxy",
      ownerId: demo.id,
      nodeId: localNode.id,
      groupId: group.id,
      planId: createdPlans[0].id,
      presetId: createdPresets[4].id,
      status: "STOPPED",
      software: "VELOCITY",
      version: "3.4.0",
      ramGb: 2,
      cpuCores: 1,
      storageGb: 15,
      backupSlots: 1,
      numericIp: localNode.publicIp,
      port: 25566,
      bedrockPort: Number(process.env.BEDROCK_PORT_RANGE_START ?? 19132) + 1,
      provisioner: kind,
      monthlyPrice: q(25),
      expiresAt: in30,
      startupDirty: true,
    },
  });
  await prisma.server.create({
    data: {
      name: "Legacy Factions (external)",
      ownerId: demo.id,
      status: "RUNNING",
      software: "PAPER",
      version: "1.8.9",
      ramGb: 4,
      cpuCores: 2,
      storageGb: 40,
      numericIp: "51.89.10.42",
      port: 25565,
      provisioner: "EXTERNAL",
      isExternal: true,
      countsTowardPool: false,
      monthlyPrice: 0,
    },
  });

  let balance = 0;
  const ledger: { type: "DEPOSIT" | "SERVER_PURCHASE" | "ADMIN_ADJUSTMENT"; amount: number; note: string; serverId?: string; actorId?: string }[] = [
    { type: "DEPOSIT", amount: q(150), note: "Received transfer via Discord ticket #101", actorId: admin.id },
    { type: "SERVER_PURCHASE", amount: -q(68), note: "Order: DriftPVP Practice (PvP Pro + subdomain)", serverId: practice.id },
    { type: "SERVER_PURCHASE", amount: -q(25), note: "Order: Lobby Proxy (Starter)" },
    { type: "ADMIN_ADJUSTMENT", amount: q(43), note: "Welcome bonus credit", actorId: admin.id },
  ];
  for (const [i, t] of ledger.entries()) {
    balance += t.amount;
    await prisma.walletTransaction.create({
      data: { userId: demo.id, ...t, balanceAfter: balance, createdAt: new Date(Date.now() - (ledger.length - i) * 86_400_000) },
    });
  }
  await prisma.user.update({ where: { id: demo.id }, data: { walletBalance: balance } });

  const ticket = await prisma.ticket.create({
    data: { userId: demo.id, subject: "Top-up request: 100 QAR", category: "TOPUP", status: "OPEN", topUpAmount: q(100) },
  });
  await prisma.ticketMessage.create({
    data: { ticketId: ticket.id, authorId: demo.id, body: "Hi! I just sent 100 QAR by bank transfer, reference player@example.com. Thanks!" },
  });

  await prisma.scheduledTask.create({
    data: { serverId: practice.id, name: "Nightly restart (05:00 Qatar)", cron: "0 5 * * *", action: "RESTART" },
  });

  await prisma.auditLog.create({ data: { actorId: admin.id, action: "settings.update", targetType: "system", targetId: "seed", details: { message: "Initial seed completed" } } });

  console.log(`[seed] Done. Admin login: ${adminEmail}${process.env.ADMIN_PASSWORD ? "" : " / ChangeMe123! (change it immediately)"}`);
  if (demoLogins) console.log("[seed] Demo logins enabled: player@example.com / Player123!, staff@example.com / Staff123!");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
