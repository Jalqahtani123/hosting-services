#!/usr/bin/env bash
# Prepares /DATA/AppData/matrix-whatsapp: folders, secrets and all configs.
# Safe to run again. It never starts the stack.
set -euo pipefail

SERVER_NAME="matrix.n8nbot.bid"
SERVER_IP="192.168.100.236"
ADMIN_MXID="@jassem:${SERVER_NAME}"
BOT_MXID="@claude_bot:${SERVER_NAME}"
DEFAULT_DIR="/DATA/AppData/matrix-whatsapp"
TARGET_DIR="${TARGET_DIR:-$DEFAULT_DIR}"

SYNAPSE_IMAGE="matrixdotorg/synapse:latest"
BRIDGE_IMAGE="dock.mau.dev/mautrix/whatsapp:latest"

die() { echo "ERROR: $*" >&2; exit 1; }
log() { echo "==> $*"; }

[ "$(id -u)" -eq 0 ] || die "run as root: sudo bash setup.sh"
command -v docker >/dev/null || die "docker not found"
docker info >/dev/null 2>&1 || die "cannot reach the Docker daemon"
[[ "$TARGET_DIR" = /* ]] || die "TARGET_DIR must be an absolute path"

SRC_DIR="$(cd "$(dirname "$0")" && pwd -P)"
SYN="$TARGET_DIR/synapse"
BRIDGE="$TARGET_DIR/mautrix-whatsapp"
umask 077

log "Creating folders in $TARGET_DIR"
mkdir -p "$SYN/appservices" "$TARGET_DIR/postgres" "$BRIDGE" "$TARGET_DIR/bot" "$TARGET_DIR/initdb"
chmod 755 "$TARGET_DIR" "$TARGET_DIR/initdb" "$TARGET_DIR/bot"

# copy <relative path> <mode>; skips the copy when setup.sh already runs from TARGET_DIR.
copy() {
  [ "$SRC_DIR/$1" -ef "$TARGET_DIR/$1" ] || cp "$SRC_DIR/$1" "$TARGET_DIR/$1"
  chmod "$2" "$TARGET_DIR/$1"
}
copy initdb/init-databases.sql 644 # read by the postgres user inside the container
copy bot/wa_claude_bot.py 755
copy bot/requirements.txt 644
copy bot/Dockerfile 644
copy README.md 644
[ -f "$TARGET_DIR/bot/known_contacts.json" ] || copy bot/known_contacts.json 644

compose="$(sed "s|$DEFAULT_DIR|$TARGET_DIR|g" "$SRC_DIR/docker-compose.yml")"
printf '%s\n' "$compose" >"$TARGET_DIR/docker-compose.yml"
chmod 644 "$TARGET_DIR/docker-compose.yml"

random_hex() { od -An -tx1 -N32 /dev/urandom | tr -d ' \n'; }

ENV_FILE="$TARGET_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
  [ ! -f "$TARGET_DIR/postgres/PG_VERSION" ] ||
    die "postgres data exists but $ENV_FILE is missing; restore the old .env"
  log "Generating .env"
  printf 'POSTGRES_PASSWORD=%s\nSYNAPSE_REGISTRATION_SECRET=%s\n' \
    "$(random_hex)" "$(random_hex)" >"$ENV_FILE"
fi
chmod 600 "$ENV_FILE"

env_value() { sed -n "s/^$1=//p" "$ENV_FILE" | head -n 1; }
POSTGRES_PASSWORD="$(env_value POSTGRES_PASSWORD)"
SYNAPSE_REGISTRATION_SECRET="$(env_value SYNAPSE_REGISTRATION_SECRET)"
[[ "$POSTGRES_PASSWORD" =~ ^[A-Za-z0-9._~-]+$ ]] || die "POSTGRES_PASSWORD in .env must be non-empty and URL-safe"
[ -n "$SYNAPSE_REGISTRATION_SECRET" ] || die "SYNAPSE_REGISTRATION_SECRET is missing in .env"

if [ ! -f "$TARGET_DIR/bot/.env" ]; then
  cat >"$TARGET_DIR/bot/.env" <<ENV
# No quotes around values. See README.md.
MATRIX_HOMESERVER=http://127.0.0.1:25002
MY_MXID=$ADMIN_MXID
MATRIX_ACCESS_TOKEN=
# Your own WhatsApp number(s), international format, comma separated.
OWN_WHATSAPP_IDS=
# Output of "claude setup-token" (or set ANTHROPIC_API_KEY instead).
CLAUDE_CODE_OAUTH_TOKEN=
DRY_RUN=1
ENV
fi
chmod 600 "$TARGET_DIR/bot/.env"

# Double puppeting appservice: lets the bridge act as your own Matrix user, so
# you auto-join chats and messages sent from your phone show up as you.
DP_FILE="$SYN/appservices/doublepuppet.yaml"
if [ ! -f "$DP_FILE" ]; then
  log "Generating double puppet appservice"
  cat >"$DP_FILE" <<YAML
id: doublepuppet
url:
as_token: $(random_hex)
hs_token: $(random_hex)
sender_localpart: doublepuppet_$(random_hex)
rate_limited: false
namespaces:
  users:
    - regex: '@.*:${SERVER_NAME//./\\.}'
      exclusive: false
YAML
fi
DP_TOKEN="$(sed -n 's/^as_token: //p' "$DP_FILE")"
[ -n "$DP_TOKEN" ] || die "no as_token in $DP_FILE"

if [ ! -f "$SYN/homeserver.yaml" ]; then
  log "Generating Synapse config for $SERVER_NAME"
  docker run --rm -v "$SYN:/data" \
    -e SYNAPSE_SERVER_NAME="$SERVER_NAME" -e SYNAPSE_REPORT_STATS=no \
    "$SYNAPSE_IMAGE" generate
fi

log "Configuring homeserver.yaml"
export POSTGRES_PASSWORD SYNAPSE_REGISTRATION_SECRET SERVER_NAME
docker run --rm -i --network none -v "$SYN:/data" \
  -e POSTGRES_PASSWORD -e SYNAPSE_REGISTRATION_SECRET -e SERVER_NAME \
  -e PUBLIC_BASEURL="http://${SERVER_IP}:25002/" \
  --entrypoint python "$SYNAPSE_IMAGE" - <<'PY'
import os
import yaml

path = "/data/homeserver.yaml"
with open(path) as handle:
    config = yaml.safe_load(handle)
if config["server_name"] != os.environ["SERVER_NAME"]:
    raise SystemExit("homeserver.yaml has a different server_name; it cannot be changed")

config["database"] = {
    "name": "psycopg2",
    "args": {
        "user": "matrix",
        "password": os.environ["POSTGRES_PASSWORD"],
        "dbname": "synapse",
        "host": "postgres",
        "port": 5432,
        "cp_min": 5,
        "cp_max": 10,
    },
}
config["listeners"] = [{
    "port": 8008,
    "type": "http",
    "tls": False,
    "x_forwarded": True,
    "bind_addresses": ["0.0.0.0"],
    "resources": [{"names": ["client", "federation"], "compress": False}],
}]
config["enable_registration"] = False
config["public_baseurl"] = os.environ["PUBLIC_BASEURL"]
config["registration_shared_secret"] = os.environ["SYNAPSE_REGISTRATION_SECRET"]
config["app_service_config_files"] = [
    "/data/appservices/whatsapp-registration.yaml",
    "/data/appservices/doublepuppet.yaml",
]
with open(path, "w") as handle:
    yaml.safe_dump(config, handle, sort_keys=False)
PY

if [ ! -f "$BRIDGE/config.yaml" ]; then
  log "Generating default bridge config"
  docker run --rm -v "$BRIDGE:/data" "$BRIDGE_IMAGE" >/dev/null
  [ -f "$BRIDGE/config.yaml" ] || die "the bridge image did not create config.yaml"
fi

log "Configuring bridge config.yaml"
export ADMIN_MXID BOT_MXID
export DB_URI="postgres://matrix:${POSTGRES_PASSWORD}@postgres:5432/mautrix?sslmode=disable"
export DP_SECRET="as_token:${DP_TOKEN}"
docker run --rm --network none -v "$BRIDGE:/data" \
  -e SERVER_NAME -e ADMIN_MXID -e BOT_MXID -e DB_URI -e DP_SECRET \
  --entrypoint yq "$BRIDGE_IMAGE" -i '
    .homeserver.address = "http://synapse:8008" |
    .homeserver.domain = strenv(SERVER_NAME) |
    .appservice.address = "http://mautrix-whatsapp:29318" |
    .appservice.hostname = "0.0.0.0" |
    .appservice.port = 29318 |
    .database.type = "postgres" |
    .database.uri = strenv(DB_URI) |
    .bridge.permissions = {} |
    .bridge.permissions[strenv(ADMIN_MXID)] = "admin" |
    .bridge.permissions[strenv(BOT_MXID)] = "user" |
    .double_puppet.servers = {} |
    .double_puppet.secrets = {} |
    .double_puppet.secrets[strenv(SERVER_NAME)] = strenv(DP_SECRET) |
    .matrix.ghost_extra_profile_info = true |
    .encryption.allow = false |
    .encryption.default = false |
    .encryption.require = false
  ' /data/config.yaml

# Generate the registration when it is missing or no longer matches config.yaml.
config_token="$(docker run --rm --network none -v "$BRIDGE:/data" --entrypoint yq \
  "$BRIDGE_IMAGE" '.appservice.as_token' /data/config.yaml)"
registration_token="$(sed -n 's/^as_token: //p' "$BRIDGE/registration.yaml" 2>/dev/null || true)"
if [ -z "$registration_token" ] || [ "$registration_token" != "$config_token" ]; then
  log "Generating bridge registration"
  docker run --rm --network none -v "$BRIDGE:/data" --entrypoint /usr/bin/mautrix-whatsapp \
    "$BRIDGE_IMAGE" -g -c /data/config.yaml -r /data/registration.yaml
fi

log "Setting permissions"
cp "$BRIDGE/registration.yaml" "$SYN/appservices/whatsapp-registration.yaml"
chmod 600 "$BRIDGE/config.yaml" "$BRIDGE/registration.yaml" \
  "$SYN/homeserver.yaml" "$SYN"/appservices/*.yaml
chown -R 991:991 "$SYN"

cat <<DONE

Setup finished. Nothing has been started. Next:
  cd $TARGET_DIR
  docker compose up -d
Then follow README.md.
DONE
