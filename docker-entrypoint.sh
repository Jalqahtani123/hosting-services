#!/bin/sh
set -e

# ── Persistent .env: first boot copies the bundled template next to the data folders, every boot loads it ──
CONF_DIR="${APP_CONFIG_DIR:-/DATA/AppData/mc-hosting}"
ENV_FILE="${APP_ENV_FILE:-$CONF_DIR/.env}"
export APP_ENV_FILE="$ENV_FILE"
if [ -d "$CONF_DIR" ] && [ ! -f "$ENV_FILE" ] && [ -f /app/.env.example ]; then
  if cp /app/.env.example "$ENV_FILE" 2>/dev/null; then
    chmod 600 "$ENV_FILE" 2>/dev/null || true
    [ "$(id -u)" = "0" ] && chown node:node "$ENV_FILE" 2>/dev/null || true
    echo "[entrypoint] Created $ENV_FILE from the bundled .env.example. Edit it and restart the container to apply your own values."
  fi
fi
# Export non-empty KEY=VALUE lines (never overriding a variable that is already set). The file is parsed, not executed.
if [ -f "$ENV_FILE" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%"${line##*[![:space:]]}"}"
    case "$line" in ""|\#*) continue ;; esac
    key="${line%%=*}"; val="${line#*=}"
    case "$key" in *[!A-Za-z0-9_]*|"") continue ;; esac
    val="${val%\"}"; val="${val#\"}"
    [ -n "$val" ] || continue
    eval "cur=\${$key:-}"
    [ -z "$cur" ] && export "$key=$val"
  done < "$ENV_FILE"
fi

# Template placeholders are publicly known strings: never let them act as real credentials.
for pair in "ADMIN_PASSWORD=your-strong-admin-password" "FALLBACK_ADMIN_PASSWORD=your-fallback-password"; do
  k="${pair%%=*}"; v="${pair#*=}"
  eval "cur=\${$k:-}"
  [ "$cur" = "$v" ] && unset "$k"
done
case "${STRIPE_SECRET_KEY:-}" in *your_copied*) unset STRIPE_SECRET_KEY ;; esac
case "${STRIPE_WEBHOOK_SECRET:-}" in *your_copied*) unset STRIPE_WEBHOOK_SECRET ;; esac

# ── Built-in defaults: none of these need to be in .env (an explicit value always wins) ──
export PROVISIONER_MODE="${PROVISIONER_MODE:-docker}"
export TZ="${TZ:-Asia/Qatar}"
export AUTH_TRUST_HOST="${AUTH_TRUST_HOST:-true}"
export DOMAIN_SUFFIX="${DOMAIN_SUFFIX:-driftpvp.fun}"
export DOWNTIME_GRACE_HOURS="${DOWNTIME_GRACE_HOURS:-6}"
export DOWNTIME_OUTAGE_MINUTES="${DOWNTIME_OUTAGE_MINUTES:-5}"
export SERVERS_DATA_DIR="${SERVERS_DATA_DIR:-/DATA/AppData/driftpvp-servers}"
export HOST_SERVERS_DIR="${HOST_SERVERS_DIR:-$SERVERS_DATA_DIR}"
export BACKUPS_DATA_DIR="${BACKUPS_DATA_DIR:-/DATA/AppData/mc-hosting/backups}"
export UPLOADS_DATA_DIR="${UPLOADS_DATA_DIR:-/DATA/AppData/mc-hosting/uploads}"

# DATABASE_URL is built from POSTGRES_PASSWORD unless it is set explicitly.
if [ -z "${DATABASE_URL:-}" ]; then
  DATABASE_URL="postgresql://mchost:${POSTGRES_PASSWORD:-change-this-db-password}@mc-host-db:5432/mchost?schema=public"
  export DATABASE_URL
fi

# A placeholder AUTH_SECRET is replaced by a generated one, stored beside the .env so sessions survive restarts.
case "${AUTH_SECRET:-}" in
  ""|replace-with-openssl-rand-base64-32|replace-with-random-32-char-secret)
    SECRET_FILE="$CONF_DIR/.auth-secret"
    if [ ! -s "$SECRET_FILE" ]; then
      node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("base64"))' > "$SECRET_FILE" 2>/dev/null || true
      chmod 600 "$SECRET_FILE" 2>/dev/null || true
      [ "$(id -u)" = "0" ] && chown node:node "$SECRET_FILE" 2>/dev/null || true
    fi
    if [ -s "$SECRET_FILE" ]; then
      AUTH_SECRET="$(cat "$SECRET_FILE")"; export AUTH_SECRET
      echo "[entrypoint] AUTH_SECRET was a placeholder: using a generated secret stored in $SECRET_FILE. Set your own in .env to replace it."
    fi ;;
esac

# ── Phase 1 (root): fix permissions, grant docker.sock access, then drop privileges ──
if [ "$(id -u)" = "0" ]; then
  for d in "$SERVERS_DATA_DIR" "$BACKUPS_DATA_DIR" "$UPLOADS_DATA_DIR"; do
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

echo "[entrypoint] Applying the production seed (idempotent: owner account, node, plan formula, network showcase; demo plans only while Demo Mode is on)…"
node /app/prisma/seed.js

echo "[entrypoint] Starting web server on port ${PORT:-3000} (PROVISIONER_MODE=${PROVISIONER_MODE:-docker})"
exec "$@"
