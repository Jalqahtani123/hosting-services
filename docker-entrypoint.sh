#!/bin/sh
set -e

# ── Phase 1 (root): fix permissions, grant docker.sock access, then drop privileges ──
if [ "$(id -u)" = "0" ]; then
  for d in "${SERVERS_DATA_DIR:-/app/data/servers}" "${BACKUPS_DATA_DIR:-/app/data/backups}" "${UPLOADS_DATA_DIR:-/app/data/uploads}"; do
    mkdir -p "$d"
    chown node:node "$d" 2>/dev/null || true
  done
  if [ -S /var/run/docker.sock ]; then
    gid="$(stat -c %g /var/run/docker.sock)"
    grp="$(awk -F: -v g="$gid" '$3==g {print $1; exit}' /etc/group)"
    if [ -z "$grp" ]; then
      grp=dockerhost
      addgroup -g "$gid" "$grp"
    fi
    addgroup node "$grp" 2>/dev/null || true
    echo "[entrypoint] Docker socket detected (gid $gid) — real server provisioning available."
  fi
  exec su-exec node "$0" "$@"
fi

# ── Phase 2 (node): migrate, seed once, start ──
case "${AUTH_SECRET:-}" in
  ""|replace-with-openssl-rand-base64-32)
    echo "[entrypoint] WARNING: AUTH_SECRET is empty or still the placeholder — anyone who knows it can forge sessions. Set it to the output of: openssl rand -base64 32" >&2 ;;
esac
PRISMA="node /opt/prisma-cli/node_modules/prisma/build/index.js"

echo "[entrypoint] Applying database migrations…"
i=0
until $PRISMA migrate deploy --schema /app/prisma/schema.prisma; do
  i=$((i + 1))
  if [ "$i" -ge 30 ]; then
    echo "[entrypoint] Database still unreachable after 30 attempts — giving up." >&2
    exit 1
  fi
  echo "[entrypoint] Database not ready yet (attempt $i/30), retrying in 3s…"
  sleep 3
done

echo "[entrypoint] Applying the production seed (idempotent: owner account, node, plan formula, network showcase — never demo data)…"
node /app/prisma/seed.js

echo "[entrypoint] Starting web server on port ${PORT:-3000} (PROVISIONER_MODE=${PROVISIONER_MODE:-docker})"
exec "$@"
