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

BRIDGE_IMAGE="dock.mau.dev/mautrix/whatsapp:latest"

die() { echo "ERROR: $*" >&2; exit 1; }
log() { echo "==> $*"; }

[ "$(id -u)" -eq 0 ] || die "run as root: sudo bash setup.sh"
command -v docker >/dev/null || die "docker not found"
docker info >/dev/null 2>&1 || die "cannot reach the Docker daemon"
[[ "$TARGET_DIR" = /* ]] || die "TARGET_DIR must be an absolute path"

SRC_DIR="$(cd "$(dirname "$0")" && pwd -P)"
BRIDGE="$TARGET_DIR/mautrix-whatsapp"
umask 077

log "Creating folders in $TARGET_DIR"
mkdir -p "$TARGET_DIR/continuwuity" "$BRIDGE" "$TARGET_DIR/bot"
chmod 755 "$TARGET_DIR" "$TARGET_DIR/bot"

# Upgrade from the earlier Synapse setup: its sync position is meaningless here.
# The old synapse/, postgres/ and initdb/ folders are left alone.
if [ -d "$TARGET_DIR/synapse" ] && [ -f "$TARGET_DIR/bot/state.json" ] &&
  [ ! -f "$TARGET_DIR/continuwuity/CURRENT" ]; then
  log "Moving the old bot state to bot/state.json.synapse.bak"
  mv "$TARGET_DIR/bot/state.json" "$TARGET_DIR/bot/state.json.synapse.bak"
fi

# copy <relative path> <mode>; skips the copy when setup.sh already runs from TARGET_DIR.
copy() {
  [ "$SRC_DIR/$1" -ef "$TARGET_DIR/$1" ] || cp "$SRC_DIR/$1" "$TARGET_DIR/$1"
  chmod "$2" "$TARGET_DIR/$1"
}
copy bot/wa_claude_bot.py 755
copy bot/wa_text.py 644
copy bot/requirements.txt 644
copy bot/Dockerfile 644
copy README.md 644
# Yours to edit: never overwritten once they exist.
for file in bot/known_contacts.json bot/RULES.md CLAUDE.md; do
  [ -f "$TARGET_DIR/$file" ] || copy "$file" 644
done

compose="$(sed "s|$DEFAULT_DIR|$TARGET_DIR|g" "$SRC_DIR/docker-compose.yml")"
printf '%s\n' "$compose" >"$TARGET_DIR/docker-compose.yml"
chmod 644 "$TARGET_DIR/docker-compose.yml"

random_hex() { od -An -tx1 -N32 /dev/urandom | tr -d ' \n'; }

ENV_FILE="$TARGET_DIR/.env"
[ -f "$ENV_FILE" ] || : >"$ENV_FILE"
chmod 600 "$ENV_FILE"
if ! grep -q '^CONTINUWUITY_REGISTRATION_TOKEN=.' "$ENV_FILE"; then
  log "Adding CONTINUWUITY_REGISTRATION_TOKEN to .env"
  # Start on a new line so that existing content is never joined with it.
  [ -z "$(tail -c 1 "$ENV_FILE")" ] || echo >>"$ENV_FILE"
  printf 'CONTINUWUITY_REGISTRATION_TOKEN=%s\n' "$(random_hex)" >>"$ENV_FILE"
fi

if [ ! -f "$TARGET_DIR/bot/.env" ]; then
  cat >"$TARGET_DIR/bot/.env" <<ENV
# No quotes around values. See README.md.
MATRIX_HOMESERVER=http://${SERVER_IP}:25002
MY_MXID=$ADMIN_MXID
MATRIX_ACCESS_TOKEN=
# Your own WhatsApp number(s), international format, comma separated.
OWN_WHATSAPP_IDS=
# Output of "claude setup-token" (or set ANTHROPIC_API_KEY instead).
CLAUDE_CODE_OAUTH_TOKEN=
# Set this to the cheapest model your account offers.
CLAUDE_MODEL=
# Time zone for "AI stop" (until midnight) and once-a-day greetings.
BOT_TZ=Asia/Qatar
ADMIN_ROOM_ID=!GQCdai6kaaMAkrGN0VKC8BOK9b1_ZkFWWbmdG5w4awU
DRY_RUN=1
ENV
fi
chmod 600 "$TARGET_DIR/bot/.env"

# Double puppeting appservice: lets the bridge act as your own Matrix user, so
# you auto-join chats and messages sent from your phone show up as you.
DP_FILE="$BRIDGE/doublepuppet.yaml"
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

if [ ! -f "$BRIDGE/config.yaml" ]; then
  log "Generating default bridge config"
  docker run --rm -v "$BRIDGE:/data" "$BRIDGE_IMAGE" >/dev/null
  [ -f "$BRIDGE/config.yaml" ] || die "the bridge image did not create config.yaml"
fi

log "Configuring bridge config.yaml"
export SERVER_NAME ADMIN_MXID BOT_MXID
export DB_URI="file:/data/mautrix-whatsapp.db?_txlock=immediate"
export DP_SECRET="as_token:${DP_TOKEN}"
docker run --rm --network none -v "$BRIDGE:/data" \
  -e SERVER_NAME -e ADMIN_MXID -e BOT_MXID -e DB_URI -e DP_SECRET \
  --entrypoint yq "$BRIDGE_IMAGE" -i '
    .homeserver.address = "http://continuwuity:8008" |
    .homeserver.domain = strenv(SERVER_NAME) |
    .appservice.address = "http://mautrix-whatsapp:29318" |
    .appservice.hostname = "0.0.0.0" |
    .appservice.port = 29318 |
    .database.type = "sqlite3-fk-wal" |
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
chmod 700 "$TARGET_DIR/continuwuity"
chmod 600 "$BRIDGE/config.yaml" "$BRIDGE/registration.yaml" "$DP_FILE"

cat <<DONE

Setup finished. Nothing has been started. Next:
  cd $TARGET_DIR
  docker compose up -d
Then follow README.md: the bridge stays in a restart loop until you have
registered it in the #admins room.
DONE
