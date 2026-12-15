#!/bin/sh
# Fresh QA database + fixtures, then (re)start the BUILT standalone app on the given port. Builds nothing: run `npx next build` first.
#   scripts/qa-reset.sh <app-port> [env-file]
# env-file = the block printed by e2e/harness/start.mjs (qa-run.sh passes it). Optional env: QA_DB (default mchost_qa),
# PGHOST/PGUSER/PGPORT (default 127.0.0.1 / postgres / 5432), QA_LOG (app log path), QA_PID_FILE.
set -e
PORT="${1:?usage: qa-reset.sh <app-port> [env-file]}"
ENV_FILE="$2"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

set -a
[ -f ./.env ] && . ./.env
[ -n "$ENV_FILE" ] && . "$ENV_FILE"
set +a

QA_DB="${QA_DB:-mchost_qa}"
export PGHOST="${PGHOST:-127.0.0.1}" PGUSER="${PGUSER:-postgres}" PGPORT="${PGPORT:-5432}"
export DATABASE_URL="postgresql://$PGUSER@$PGHOST:$PGPORT/$QA_DB"
export PROVISIONER_MODE="${PROVISIONER_MODE:-docker}" QA_REAL_NODE=1 PUBLIC_IP="${PUBLIC_IP:-130.94.60.160}"
export AUTH_URL="${AUTH_URL:-http://localhost:$PORT}" AUTH_TRUST_HOST=true NODE_ENV=production ALLOW_TEST_SEED=true
PID_FILE="${QA_PID_FILE:-${TMPDIR:-/tmp}/qa-app-$PORT.pid}"
LOG="${QA_LOG:-${TMPDIR:-/tmp}/qa-app-$PORT.log}"

# stop only the app this script started earlier
if [ -f "$PID_FILE" ]; then kill "$(cat "$PID_FILE")" 2>/dev/null || true; rm -f "$PID_FILE"; sleep 1; fi

psql -qc "drop database if exists $QA_DB with (force)" -c "create database $QA_DB" postgres >/dev/null
[ -n "$SERVERS_DATA_DIR" ] && mkdir -p "$SERVERS_DATA_DIR" && find "$SERVERS_DATA_DIR" -mindepth 1 -delete
npx prisma migrate deploy >/dev/null 2>&1
npx tsx prisma/seed-test.ts 2>&1 | grep -E "Fixtures ready|Error|error" || { echo "seed failed" >&2; exit 1; }

[ -f .next/standalone/server.js ] || { echo "no .next/standalone build: run 'npx next build' first" >&2; exit 1; }
rm -rf .next/standalone/.next/static && cp -r .next/static .next/standalone/.next/static && cp -r public .next/standalone/
PORT="$PORT" HOSTNAME=0.0.0.0 nohup node .next/standalone/server.js > "$LOG" 2>&1 &
echo $! > "$PID_FILE"
timeout 60 sh -c "until curl -sf localhost:$PORT/api/health >/dev/null; do sleep 1; done" && echo "app up on :$PORT (db $QA_DB, pid $(cat "$PID_FILE"))"
