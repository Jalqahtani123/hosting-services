-- AlterTable
ALTER TABLE "User" ADD COLUMN     "createdByAdminId" TEXT,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "staffPermissions" JSONB,
ADD COLUMN     "staffTitle" TEXT;

-- AlterTable
ALTER TABLE "Node" ADD COLUMN     "bedrockPortFrom" INTEGER NOT NULL DEFAULT 19160,
ADD COLUMN     "bedrockPortTo" INTEGER NOT NULL DEFAULT 19259,
ALTER COLUMN "portRangeFrom" SET DEFAULT 25600,
ALTER COLUMN "portRangeTo" SET DEFAULT 25699;

-- AlterTable
ALTER TABLE "Server" ADD COLUMN     "craftyNodeId" TEXT,
ADD COLUMN     "isOwnerReserved" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "PromoCode" ADD COLUMN     "barQueueOrder" INTEGER,
ADD COLUMN     "barTextAr" TEXT,
ADD COLUMN     "barTextEn" TEXT;

-- AlterTable
ALTER TABLE "SiteSettings" ADD COLUMN     "ramGuardMinFreeGb" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "CustomPlanConfig" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "pricePerGbQar" INTEGER NOT NULL DEFAULT 5,
    "minRamGb" INTEGER NOT NULL DEFAULT 2,
    "maxRamGb" INTEGER NOT NULL DEFAULT 16,
    "ramStepGb" INTEGER NOT NULL DEFAULT 1,
    "nvmeGbPerRamGb" INTEGER NOT NULL DEFAULT 10,
    "backupSlotsIncluded" INTEGER NOT NULL DEFAULT 3,
    "customSubdomainPriceQar" INTEGER NOT NULL DEFAULT 0,
    "dedicatedPortIncluded" BOOLEAN NOT NULL DEFAULT true,
    "vcpuTiersJson" JSONB NOT NULL DEFAULT '[{"maxRam":3,"vcpu":2},{"maxRam":6,"vcpu":3},{"maxRam":12,"vcpu":4},{"maxRam":999,"vcpu":6}]',
    "allowedSoftwareJson" JSONB NOT NULL DEFAULT '["PAPER","PURPUR","VANILLA","FABRIC","FORGE","BEDROCK_GEYSER"]',
    "workloadChipsJson" JSONB NOT NULL DEFAULT '[{"label":"4 GB Friends SMP","labelAr":"4 جيجابايت سيرفر أصدقاء","ramGb":4},{"label":"8 GB Paper PvP","labelAr":"8 جيجابايت PvP","ramGb":8},{"label":"12 GB Modded","labelAr":"12 جيجابايت مودات","ramGb":12}]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomPlanConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NetworkShowcaseServer" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "categoryBadgeEn" TEXT NOT NULL,
    "categoryBadgeAr" TEXT NOT NULL,
    "descriptionEn" TEXT NOT NULL,
    "descriptionAr" TEXT NOT NULL,
    "accentColor" TEXT NOT NULL DEFAULT '#10b981',
    "iconName" TEXT NOT NULL DEFAULT 'Swords',
    "connectAddress" TEXT NOT NULL DEFAULT 'play.driftpvp.fun',
    "supportedVersions" TEXT NOT NULL DEFAULT '1.8 – 1.21.11',
    "pingHost" TEXT,
    "pingPort" INTEGER,
    "craftyServerId" TEXT,
    "pingSource" TEXT NOT NULL DEFAULT 'MANUAL',
    "cachedOnlinePlayers" INTEGER NOT NULL DEFAULT 0,
    "cachedMaxPlayers" INTEGER NOT NULL DEFAULT 100,
    "cachedOnline" BOOLEAN NOT NULL DEFAULT true,
    "lastPingedAt" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isFeatured" BOOLEAN NOT NULL DEFAULT false,
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NetworkShowcaseServer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NetworkShowcaseServer_slug_key" ON "NetworkShowcaseServer"("slug");

-- CreateIndex
CREATE INDEX "NetworkShowcaseServer_isVisible_sortOrder_idx" ON "NetworkShowcaseServer"("isVisible", "sortOrder");


-- Existing staff keep what they could do before granular permissions existed
-- (support desk, server operations, Crafty monitor, templates). The Admin can narrow it in Users & wallets.
UPDATE "User" SET "staffPermissions" = '{"presetName":"CUSTOM","canViewCustomerEmail":true,"canViewWalletBalances":true,"canViewServerIpAndSftp":true,"canViewTickets":true,"canReplyTickets":true,"canManageGraceHolds":true,"canViewTopUpReceipts":true,"canViewAllServers":true,"canPowerServers":true,"canSendConsoleCommands":true,"canEditServerFiles":true,"canInspectPlayerInventory":true,"canCloneTemplates":true,"canViewCraftyMonitor":true,"canControlCraftyServers":true,"canManageNetworkShowcase":false,"canBroadcastMaintenance":false,"canViewPortScanner":true}'
WHERE "role" = 'STAFF' AND "staffPermissions" IS NULL;
