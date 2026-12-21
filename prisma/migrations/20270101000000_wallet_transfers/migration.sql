-- Additive only: email-to-email wallet transfers and each customer's saved recipients.
ALTER TYPE "WalletTxType" ADD VALUE 'TRANSFER_OUT';
ALTER TYPE "WalletTxType" ADD VALUE 'TRANSFER_IN';

CREATE TABLE "WalletRecipient" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletRecipient_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WalletRecipient_ownerId_recipientId_key" ON "WalletRecipient"("ownerId", "recipientId");
CREATE INDEX "WalletRecipient_ownerId_lastUsedAt_idx" ON "WalletRecipient"("ownerId", "lastUsedAt");

ALTER TABLE "WalletRecipient" ADD CONSTRAINT "WalletRecipient_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WalletRecipient" ADD CONSTRAINT "WalletRecipient_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
