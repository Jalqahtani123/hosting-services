-- Custom builder: per-unit QAR prices and hard caps for extra vCPU, disk, ports, backups, databases and players,
-- plus admin-only RAM ceiling, cap multiplier and node-capacity override. Defaults keep the current behaviour.
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "extraVcpuPriceQar" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "extraVcpuMax" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "extraDiskPriceQar" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "extraDiskMaxGb" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "extraPortPriceQar" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "extraPortsMax" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "extraBackupPriceQar" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "extraBackupsMax" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "databasesIncluded" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "databasePriceQar" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "databasesMax" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "extraPlayersPriceQar" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "extraPlayersMax" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "adminMaxRamGb" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "adminCapMultiplier" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "CustomPlanConfig" ADD COLUMN IF NOT EXISTS "adminOverrideNodeCapacity" BOOLEAN NOT NULL DEFAULT false;
