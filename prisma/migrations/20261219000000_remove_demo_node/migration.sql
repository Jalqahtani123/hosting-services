-- Remove the fake "Lusail Pterodactyl" demo node (only when no server references it). Data fix only; no schema change.
DELETE FROM "UptimeDay" u
WHERE u."nodeId" IN (
  SELECT n."id" FROM "Node" n
  WHERE n."name" = 'Lusail Pterodactyl'
    AND NOT EXISTS (SELECT 1 FROM "Server" s WHERE s."nodeId" = n."id")
);

DELETE FROM "Node" n
WHERE n."name" = 'Lusail Pterodactyl'
  AND NOT EXISTS (SELECT 1 FROM "Server" s WHERE s."nodeId" = n."id");
