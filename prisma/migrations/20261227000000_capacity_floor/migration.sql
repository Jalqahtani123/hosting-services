-- A single running server must never lock the storefront ("0 spots, 1/1 occupied"): raise tiny stored limits to the
-- default of 10. 0 (sales paused) is left alone; free RAM remains the real limit.
UPDATE "SiteSettings" SET "maxCustomerSpots" = 10 WHERE "maxCustomerSpots" BETWEEN 1 AND 9;
UPDATE "SiteSettings" SET "maxSlots" = 10 WHERE "maxSlots" BETWEEN 1 AND 9;
UPDATE "Node" SET "maxSlots" = 10 WHERE "maxSlots" BETWEEN 1 AND 9;
