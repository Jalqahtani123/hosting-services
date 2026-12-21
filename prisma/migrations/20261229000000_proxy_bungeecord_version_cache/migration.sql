-- Additive only: BungeeCord proxy software + upstream version manifest cache.
ALTER TYPE "Software" ADD VALUE IF NOT EXISTS 'BUNGEECORD';

CREATE TABLE "VersionManifestCache" (
    "key" TEXT NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT NOT NULL,
    "stale" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "VersionManifestCache_pkey" PRIMARY KEY ("key")
);
