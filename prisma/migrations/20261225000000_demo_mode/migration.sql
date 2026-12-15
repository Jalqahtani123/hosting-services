-- Reversible Demo Mode: admin override flag and demo tagging for seeded plans.
ALTER TABLE "SiteSettings" ADD COLUMN "demoDisabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Plan" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
