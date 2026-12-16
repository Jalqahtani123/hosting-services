-- Command center "Max RAM pool" and the node RAM limit are one figure. With a single node, make both the larger of the two
-- so a stale 8 GB node limit no longer marks plans "sold out" while the pool says 24 GB.
UPDATE "Node" SET "maxRamGb" = GREATEST("maxRamGb", (SELECT "maxRamGb" FROM "SiteSettings" WHERE "id" = 'default'))
WHERE (SELECT COUNT(*) FROM "Node") = 1;
UPDATE "SiteSettings" SET "maxRamGb" = (SELECT "maxRamGb" FROM "Node" LIMIT 1)
WHERE (SELECT COUNT(*) FROM "Node") = 1;
