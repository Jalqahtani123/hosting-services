-- Additive only: manual bank-transfer / Discord-ticket top-up requests (never credit the wallet by themselves).
CREATE TYPE "TopupMethod" AS ENUM ('BANK_TRANSFER', 'DISCORD_TICKET');
CREATE TYPE "TopupRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "WalletTopupRequest" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" INTEGER,
    "method" "TopupMethod" NOT NULL,
    "status" "TopupRequestStatus" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedBy" TEXT,

    CONSTRAINT "WalletTopupRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WalletTopupRequest_code_key" ON "WalletTopupRequest"("code");
CREATE INDEX "WalletTopupRequest_status_createdAt_idx" ON "WalletTopupRequest"("status", "createdAt");
CREATE INDEX "WalletTopupRequest_userId_createdAt_idx" ON "WalletTopupRequest"("userId", "createdAt");

ALTER TABLE "WalletTopupRequest" ADD CONSTRAINT "WalletTopupRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
