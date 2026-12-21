-- Additive: card audit columns on "Payment". PCI: only last 4 digits + brand are stored.
CREATE TYPE "PaymentCreditStatus" AS ENUM ('PAID_CREDITED', 'PAID_UNCREDITED', 'PENDING', 'FAILED');
CREATE TYPE "PaymentSource" AS ENUM ('GATEWAY', 'MANUAL');

ALTER TABLE "Payment"
  ADD COLUMN "cardLast4" TEXT,
  ADD COLUMN "cardBrand" TEXT,
  ADD COLUMN "creditStatus" "PaymentCreditStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "source" "PaymentSource" NOT NULL DEFAULT 'GATEWAY',
  ADD COLUMN "adminNote" TEXT,
  ADD COLUMN "creditedByAdminId" TEXT,
  ADD COLUMN "creditedAt" TIMESTAMP(3);

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_cardLast4_digits" CHECK ("cardLast4" IS NULL OR "cardLast4" ~ '^[0-9]{4}$');

-- Backfill from existing rows
UPDATE "Payment" SET "creditStatus" = 'PAID_CREDITED', "creditedAt" = "paidAt" WHERE "status" = 'PAID' AND "walletTxId" IS NOT NULL;
UPDATE "Payment" SET "creditStatus" = 'PAID_UNCREDITED' WHERE "status" = 'PAID' AND "walletTxId" IS NULL;
UPDATE "Payment" SET "creditStatus" = 'FAILED' WHERE "status" = 'FAILED';

CREATE INDEX "Payment_cardLast4_idx" ON "Payment"("cardLast4");
CREATE INDEX "Payment_creditStatus_idx" ON "Payment"("creditStatus");
