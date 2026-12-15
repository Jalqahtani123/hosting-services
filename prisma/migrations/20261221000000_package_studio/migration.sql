-- Package & Pricing Studio: admin-managed packages, package mode, real vCPU / max-player enforcement (additive only)
ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "nameAr" TEXT;
ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "description" TEXT;
ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "maxPlayers" INTEGER NOT NULL DEFAULT 20;

ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "packageMode" TEXT NOT NULL DEFAULT 'SLIDER_ONLY';
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "maxPlayersPerGb" INTEGER NOT NULL DEFAULT 10;

ALTER TABLE "Server" ADD COLUMN IF NOT EXISTS "vcpuCount" INTEGER;
ALTER TABLE "Server" ADD COLUMN IF NOT EXISTS "maxPlayers" INTEGER;
