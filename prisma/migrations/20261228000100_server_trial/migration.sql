-- Admin custom / free-trial servers: additive columns only.
ALTER TABLE "Server" ADD COLUMN "isTrial" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Server" ADD COLUMN "trialLabel" TEXT;
ALTER TABLE "Server" ADD COLUMN "trialEndsAt" TIMESTAMP(3);
ALTER TABLE "Server" ADD COLUMN "trialConvertedAt" TIMESTAMP(3);
CREATE INDEX "Server_isTrial_trialEndsAt_idx" ON "Server"("isTrial", "trialEndsAt");
