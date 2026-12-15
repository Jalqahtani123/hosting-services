-- Data fix only (no schema change, idempotent): the primary node advertises the DriftPVP public IP.
-- Only empty / loopback / the retired 204.40.203.20 values are replaced; an admin-chosen IP is left alone.
UPDATE "Node"
SET "publicIp" = '130.94.60.160'
WHERE "name" = 'ZimaOS Local'
  AND ("publicIp" IS NULL OR "publicIp" IN ('', '127.0.0.1', '204.40.203.20'));

-- Servers created on that node copied the stale address into numericIp; point them at the node's address too.
UPDATE "Server" s
SET "numericIp" = '130.94.60.160'
FROM "Node" n
WHERE s."nodeId" = n."id"
  AND n."name" = 'ZimaOS Local'
  AND n."publicIp" = '130.94.60.160'
  AND s."numericIp" IN ('', '127.0.0.1', '204.40.203.20');
