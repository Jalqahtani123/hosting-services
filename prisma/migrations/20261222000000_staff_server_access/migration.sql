-- Per-staff server scope. NONE | SELECTED | ALL (new staff start at NONE).
ALTER TABLE "User" ADD COLUMN "serverAccessMode" TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE "User" ADD COLUMN "allowedServerIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Existing staff keep the reach they have today: before this migration any staff member holding a server-facing
-- flag (the same five flags getServerAccess checked) could reach EVERY server, so they become ALL; everyone else NONE.
UPDATE "User"
SET "serverAccessMode" = 'ALL'
WHERE "role" = 'STAFF'
  AND "staffPermissions" IS NOT NULL
  AND (
    "staffPermissions"->>'canViewAllServers' = 'true'
    OR "staffPermissions"->>'canPowerServers' = 'true'
    OR "staffPermissions"->>'canSendConsoleCommands' = 'true'
    OR "staffPermissions"->>'canEditServerFiles' = 'true'
    OR "staffPermissions"->>'canInspectPlayerInventory' = 'true'
  );
