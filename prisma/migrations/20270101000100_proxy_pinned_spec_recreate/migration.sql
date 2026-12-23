-- Data only, idempotent: proxy containers now pin their Java tag and VELOCITY_VERSION. Flag every Docker proxy so its
-- container is rebuilt from the new spec the next time it starts or restarts (nothing is restarted by this statement).
UPDATE "Server" SET "startupDirty" = true WHERE "software" IN ('VELOCITY', 'BUNGEECORD') AND "provisioner" = 'DOCKER';
