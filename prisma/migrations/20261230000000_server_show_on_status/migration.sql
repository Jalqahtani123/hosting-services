-- Additive only: opt-in flag for the public server status page.
ALTER TABLE "Server" ADD COLUMN "showOnStatus" BOOLEAN NOT NULL DEFAULT false;
