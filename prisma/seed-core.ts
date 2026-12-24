/**
 * Production seed (idempotent — runs on every container start). Creates ONLY configuration:
 *   1. the single root ADMIN (only when no ADMIN exists),
 *   2. the "ZimaOS Local" node (only when there are no nodes), customer ports 25600–25699 / 19160–19259,
 *   3. the build-your-own plan formula (5 QAR / GB) singleton,
 *   4. the five official network showcase modes (only when the showcase table is empty),
 *   plus the site-settings singleton and the Preset Store catalog (only when empty).
 * It never creates customer accounts, customer servers, tickets or wallet transactions.
 */
import type { PrismaClient, ProvisionerKind } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { defaultHomepageSections } from "../src/lib/sections";
import { BUILTIN_LIBRARY } from "../src/lib/catalog";
import { zimaPoolUpdates, ZIMA_POOL_DEFAULTS } from "../src/lib/node-pool";
import { desiredPublicIp, repairedNodeIp, STALE_NODE_IPS } from "../src/lib/node-ip";
import { DEFAULT_BEDROCK_RANGE_END, DEFAULT_BEDROCK_RANGE_START, DEFAULT_PORT_RANGE_END, DEFAULT_PORT_RANGE_START } from "../src/lib/ports";

export function provisionerFromEnv(): ProvisionerKind {
  // Customer servers run as standalone Docker containers; Crafty only feeds the owner's own network view.
  const m = (process.env.PROVISIONER_MODE || "docker").toLowerCase();
  if (m === "crafty") return "CRAFTY";
  if (m === "docker") return "DOCKER";
  if (m === "pterodactyl" || m === "pelican") return "PTERODACTYL";
  // MOCK only when asked for explicitly (tests); a typo must never put a simulated node into production.
  return m === "mock" ? "MOCK" : "DOCKER";
}

const intEnv = (v: string | undefined, d: number) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : d);

const lib = (id: string) => {
  const item = BUILTIN_LIBRARY.find((i) => i.id === id);
  if (!item) throw new Error(`missing library item ${id}`);
  return { ...item, id: `${id}_${Math.random().toString(36).slice(2, 7)}` };
};

export const NETWORK_SHOWCASE_DEFAULTS = [
  {
    slug: "velocity",
    nameEn: "Velocity",
    nameAr: "فيلوسيتي",
    categoryBadgeEn: "Proxy Hub",
    categoryBadgeAr: "بوابة الشبكة",
    descriptionEn: "Global network proxy supporting 1.8 – 1.21.11 with seamless server switching.",
    descriptionAr: "بوابة الشبكة العالمية تدعم الإصدارات 1.8 – 1.21.11 مع تنقل سلس بين السيرفرات.",
    accentColor: "#38bdf8",
    iconName: "Network",
    isFeatured: true,
  },
  {
    slug: "lobby",
    nameEn: "Lobby",
    nameAr: "اللوبي",
    categoryBadgeEn: "Main Hub",
    categoryBadgeAr: "اللوبي الرئيسي",
    descriptionEn: "Central hub with cosmetics, parkour, leaderboards and the mode selector.",
    descriptionAr: "المركز الرئيسي مع الأزياء والباركور ولوحات الصدارة واختيار الأطوار.",
    accentColor: "#a78bfa",
    iconName: "Castle",
  },
  {
    slug: "practice",
    nameEn: "Practice",
    nameAr: "التدريب",
    categoryBadgeEn: "Competitive PvP",
    categoryBadgeAr: "ساحة التدريب",
    descriptionEn: "Ranked & unranked Mace PvP, Crystal PvP, Sword, Axe and Duels.",
    descriptionAr: "مباريات مصنفة وغير مصنفة: ميس، كريستال، سيف، فأس ومبارزات.",
    accentColor: "#f43f5e",
    iconName: "Swords",
    isFeatured: true,
  },
  {
    slug: "boxpvp",
    nameEn: "BoxPvP",
    nameAr: "بوكس بي في بي",
    categoryBadgeEn: "Arena Progression",
    categoryBadgeAr: "بوكس بي في بي",
    descriptionEn: "Custom tier mines, upgradable gear sets and boss arenas.",
    descriptionAr: "مناجم بمستويات مخصصة، عتاد قابل للتطوير وساحات زعماء.",
    accentColor: "#f59e0b",
    iconName: "Box",
  },
  {
    slug: "lifesteal",
    nameEn: "Lifesteal",
    nameAr: "لايف ستيل",
    categoryBadgeEn: "Hardcore SMP",
    categoryBadgeAr: "لايف ستيل",
    descriptionEn: "Heart-stealing survival with custom enchantments and clan wars.",
    descriptionAr: "بقاء بسرقة القلوب مع سحريات مخصصة وحروب العشائر.",
    accentColor: "#ec4899",
    iconName: "Heart",
  },
];

/** Strong random owner password (24 chars, mixed classes) — used only when ADMIN_PASSWORD is unset on a fresh install. */
function generateOwnerPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = randomBytes(24);
  let out = "";
  for (let i = 0; i < 20; i++) out += alphabet[bytes[i] % alphabet.length];
  return `${out.slice(0, 5)}-${out.slice(5, 10)}-${out.slice(10, 15)}-${out.slice(15, 20)}#${bytes[20] % 10}`;
}

export async function seedProduction(prisma: PrismaClient, log: (m: string) => void = console.log) {
  // Site settings singleton
  await prisma.siteSettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      brandName: process.env.BRAND_NAME ?? "DriftPVP Hosting",
      currency: "QAR",
      domainSuffix: process.env.DOMAIN_SUFFIX ?? "driftpvp.fun",
      discordInviteUrl: "https://discord.gg/driftpvp",
      primaryColor: "#22c55e",
      accentColor: "#6366f1",
      maxSlots: 10,
      maxRamGb: 24,
      homepageSections: defaultHomepageSections() as unknown as object,
    },
  });

  // 1. Root admin — only when no ADMIN exists (a second ADMIN can never be created).
  const admins = await prisma.user.count({ where: { role: "ADMIN" } });
  if (admins === 0) {
    const domain = (process.env.DOMAIN_SUFFIX || "driftpvp.fun").trim();
    const email = (process.env.ADMIN_EMAIL?.trim() || `owner@${domain}`).toLowerCase();
    const provided = process.env.ADMIN_PASSWORD?.trim() || "";
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      await prisma.user.update({ where: { id: existing.id }, data: { role: "ADMIN", isActive: true, status: "ACTIVE" } });
      log(`[seed] Promoted existing account ${email} to the root ADMIN.`);
    } else {
      const password = provided || generateOwnerPassword();
      await prisma.user.create({ data: { email, name: "Owner", role: "ADMIN", passwordHash: await bcrypt.hash(password, 12), emailVerified: new Date() } });
      if (provided) {
        log(`[seed] Owner account created: ${email} (password from ADMIN_PASSWORD).`);
      } else {
        const lines = [`OWNER ACCOUNT CREATED  (shown once)`, `Email:    ${email}`, `Password: ${password}`, `Change it now in Dashboard → Account.`];
        const w = Math.max(...lines.map((l) => l.length));
        log(["", `┌${"─".repeat(w + 2)}┐`, ...lines.map((l) => `│ ${l.padEnd(w)} │`), `└${"─".repeat(w + 2)}┘`].join("\n"));
      }
    }
  }

  // 2. Primary ZimaOS node — only on an empty install.
  if ((await prisma.node.count()) === 0) {
    const from = intEnv(process.env.PORT_RANGE_START, DEFAULT_PORT_RANGE_START);
    const to = Math.max(from, intEnv(process.env.PORT_RANGE_END, DEFAULT_PORT_RANGE_END));
    const bFrom = intEnv(process.env.BEDROCK_PORT_RANGE_START, DEFAULT_BEDROCK_RANGE_START);
    await prisma.node.create({
      data: {
        name: "ZimaOS Local",
        region: "Doha, Qatar",
        flag: "🇶🇦",
        publicIp: desiredPublicIp(process.env.PUBLIC_IP),
        provisioner: provisionerFromEnv(),
        maxSlots: 10,
        maxRamGb: ZIMA_POOL_DEFAULTS.maxRamGb,
        maxVcpu: ZIMA_POOL_DEFAULTS.maxVcpu,
        portRangeFrom: from,
        portRangeTo: to,
        bedrockPortFrom: bFrom,
        bedrockPortTo: Math.max(bFrom, intEnv(process.env.BEDROCK_PORT_RANGE_END, bFrom + (to - from) || DEFAULT_BEDROCK_RANGE_END)),
        status: "ONLINE",
        sortOrder: 0,
      },
    });
    log("[seed] Node “ZimaOS Local” created.");
  }

  // 2a. Repair the primary node's public IP on every boot: an empty / 127.0.0.1 / old 204.40.203.20 value becomes PUBLIC_IP
  // (default 130.94.60.160). An IP an admin chose on purpose is never overridden.
  const primary = await prisma.node.findFirst({ where: { name: "ZimaOS Local" }, orderBy: { createdAt: "asc" } });
  if (primary) {
    const fixed = repairedNodeIp(primary.publicIp, process.env.PUBLIC_IP);
    if (fixed) {
      await prisma.node.update({ where: { id: primary.id }, data: { publicIp: fixed } });
      const moved = await prisma.server.updateMany({ where: { nodeId: primary.id, numericIp: { in: [...STALE_NODE_IPS] } }, data: { numericIp: fixed } });
      log(`[seed] Node “ZimaOS Local” public IP repaired: ${primary.publicIp || "(empty)"} → ${fixed}${moved.count ? ` (${moved.count} server address(es) updated — re-sync DNS in Admin → Operations)` : ""}.`);
    }
  }

  // 2a-bis. Customer pool for the owner's host (24 GB RAM + 12 vCPU sellable, 8 GB + 4 threads reserved for ZimaOS):
  // only fills values that are unset or still at an old default; admin-chosen numbers are never overwritten.
  if (primary) {
    const pool = zimaPoolUpdates({ maxRamGb: primary.maxRamGb, maxVcpu: primary.maxVcpu });
    if (Object.keys(pool).length) {
      await prisma.node.update({ where: { id: primary.id }, data: pool });
      log(`[seed] Node “ZimaOS Local” pool defaults applied: ${JSON.stringify(pool)}.`);
    }
  }

  // 2b. A node must never advertise MOCK in production: when a real backend is configured, move MOCK nodes onto it
  // (nodes only — existing servers keep the provisioner they were created with).
  const kind = provisionerFromEnv();
  if (kind !== "MOCK") {
    const moved = await prisma.node.updateMany({ where: { provisioner: "MOCK" }, data: { provisioner: kind } });
    if (moved.count) log(`[seed] ${moved.count} node(s) switched from MOCK to ${kind}.`);
  }
  // Older installs created the primary node as CRAFTY. Customer orders now run on Docker, so the primary node follows the
  // configured mode (existing servers keep their own provisioner; Crafty stays available for the owner network feed).
  if (kind === "DOCKER" && (process.env.PROVISIONER_MODE || "docker").toLowerCase() === "docker") {
    const moved = await prisma.node.updateMany({ where: { provisioner: "CRAFTY", name: "ZimaOS Local" }, data: { provisioner: "DOCKER" } });
    if (moved.count) log(`[seed] ${moved.count} node(s) switched from CRAFTY to DOCKER (customer servers run as standalone containers).`);
  }

  // 3. Build-your-own plan formula
  await prisma.customPlanConfig.upsert({ where: { id: "default" }, update: {}, create: { id: "default" } });

  // 4. Official network showcase — only when empty, so modes the Admin deleted stay deleted.
  if ((await prisma.networkShowcaseServer.count()) === 0) {
    for (const [i, m] of NETWORK_SHOWCASE_DEFAULTS.entries()) {
      await prisma.networkShowcaseServer.create({ data: { ...m, sortOrder: i, connectAddress: process.env.NETWORK_ADDRESS ?? "play.driftpvp.fun" } });
    }
    log("[seed] Network showcase created (Velocity, Lobby, Practice, BoxPvP, Lifesteal).");
  }

  // Preset Store catalog — only when empty.
  if ((await prisma.serverPreset.count()) === 0) {
    const presets = [
      { slug: "crystal-mace-pvp", name: "Mace & Crystal PvP", icon: "⚔️", description: "Hard difficulty, no spawn protection, ViaVersion for every client", software: "PAPER" as const, version: "1.21.11", recommendedRamGb: 6, javaVersion: 21, items: [lib("lib_viaversion"), lib("lib_viabackwards"), lib("lib_luckperms"), lib("lib_cfg_pvp")], properties: { pvp: true, difficulty: "hard", "spawn-protection": 0 }, featured: true },
      { slug: "boxpvp-starter", name: "BoxPvP Starter", icon: "📦", description: "Paper with permissions, essentials and PvP tuning for a BoxPvP arena", software: "PAPER" as const, version: "1.21.11", recommendedRamGb: 6, javaVersion: 21, items: [lib("lib_luckperms"), lib("lib_essentialsx"), lib("lib_viaversion"), lib("lib_cfg_pvp")], properties: { pvp: true, difficulty: "normal", "spawn-protection": 0 }, featured: true },
      { slug: "lifesteal-smp", name: "Lifesteal SMP", icon: "❤️", description: "Lifesteal-ready Purpur with Bedrock crossplay", software: "PURPUR" as const, version: "1.21.11", recommendedRamGb: 6, javaVersion: 21, items: [lib("lib_luckperms"), lib("lib_essentialsx"), lib("lib_geyser"), lib("lib_floodgate")], properties: { difficulty: "hard", hardcore: false } },
      { slug: "paper-survival", name: "Paper Survival", icon: "🌲", description: "Optimised Paper with essentials & permissions", software: "PAPER" as const, version: "1.21.11", recommendedRamGb: 4, javaVersion: 21, items: [lib("lib_luckperms"), lib("lib_essentialsx"), lib("lib_chunky"), lib("lib_cfg_paper_perf")], properties: { difficulty: "normal", "view-distance": 10 } },
      { slug: "fabric-performance", name: "Fabric Performance", icon: "⚡", description: "Fabric with Lithium, FerriteCore & Krypton for maximum TPS", software: "FABRIC" as const, version: "1.21.11", recommendedRamGb: 4, javaVersion: 21, items: [lib("lib_fabric_api"), lib("lib_lithium"), lib("lib_ferritecore"), lib("lib_krypton")], properties: {} },
    ];
    for (const [i, p] of presets.entries()) await prisma.serverPreset.create({ data: { ...p, sortOrder: i } });
    log("[seed] Preset Store catalog created.");
  }
}
