-- Permanent human-readable server slug (customer_<slug> folder + driftpvp_customer_<slug> container) and admin archive state.
ALTER TYPE "ServerStatus" ADD VALUE IF NOT EXISTS 'ARCHIVED';

ALTER TABLE "Server" ADD COLUMN "slug" TEXT;
ALTER TABLE "Server" ADD COLUMN "archivedAt" TIMESTAMP(3);
ALTER TABLE "Server" ADD COLUMN "archivedPath" TEXT;
ALTER TABLE "Server" ADD COLUMN "archivedSubdomain" TEXT;

CREATE UNIQUE INDEX "Server_slug_key" ON "Server"("slug");

-- DB-level immutability guard: once a server exists its slug can never change (not even from NULL to a value),
-- and a slugged server's display name is locked too (the folder and container are named after it).
CREATE OR REPLACE FUNCTION "server_identity_guard"() RETURNS trigger AS $$
BEGIN
  IF NEW."slug" IS DISTINCT FROM OLD."slug" THEN
    RAISE EXCEPTION 'Server slug is permanent and cannot be changed';
  END IF;
  IF OLD."slug" IS NOT NULL AND NEW."name" IS DISTINCT FROM OLD."name" THEN
    RAISE EXCEPTION 'Server name is permanent and cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Server_identity_guard"
BEFORE UPDATE ON "Server"
FOR EACH ROW EXECUTE FUNCTION "server_identity_guard"();
