-- CreateEnum
CREATE TYPE "BillingState" AS ENUM ('ACTIVE', 'GRACE_PERIOD', 'DELETED');

-- CreateEnum
CREATE TYPE "TicketPriority" AS ENUM ('NORMAL', 'HIGH', 'URGENT');

-- AlterEnum
ALTER TYPE "ProvisionerKind" ADD VALUE 'CRAFTY';

-- AlterEnum
ALTER TYPE "TicketCategory" ADD VALUE 'WORLD_BACKUP';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "maxOrderAmount" INTEGER,
ADD COLUMN     "maxWalletCap" INTEGER;

-- AlterTable
ALTER TABLE "Server" ADD COLUMN     "bedrockEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "billingState" "BillingState" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "craftyId" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "graceEndsAt" TIMESTAMP(3),
ADD COLUMN     "graceNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "javaVersion" INTEGER,
ADD COLUMN     "staffOnly" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "priority" "TicketPriority" NOT NULL DEFAULT 'NORMAL';

-- AlterTable
ALTER TABLE "SiteSettings" ADD COLUMN     "gracePeriodDays" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "maxCustomerSpots" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "maxOrderAmount" INTEGER,
ADD COLUMN     "maxWalletCap" INTEGER,
ADD COLUMN     "webhookBilling" TEXT;

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "serverId" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'info',
    "link" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaitlistEntry" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "discord" TEXT,
    "userId" TEXT,
    "note" TEXT,
    "notifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaitlistEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistEntry_email_key" ON "WaitlistEntry"("email");

-- CreateIndex
CREATE INDEX "WaitlistEntry_notifiedAt_createdAt_idx" ON "WaitlistEntry"("notifiedAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Server_craftyId_key" ON "Server"("craftyId");

-- CreateIndex
CREATE INDEX "Server_billingState_graceEndsAt_idx" ON "Server"("billingState", "graceEndsAt");

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

