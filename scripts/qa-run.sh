#!/bin/sh
# Realistic end-to-end QA run: fake Docker / Cloudflare / SMTP / Discord / Stripe / SkipCash, fresh DB, built app on :3081, Playwright.
#   npx next build && scripts/qa-run.sh [playwright grep or spec file]   e.g. scripts/qa-run.sh qa-admin
# Env: QA_PROJECTS="desktop mobile" (default both), QA_APP_PORT (default 3081). Tears down only what it started.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
APP_PORT="${QA_APP_PORT:-3081}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/driftpvp-qa-XXXXXX")"
ENV_FILE="$WORK/qa.env"
export QA_PID_FILE="$WORK/app.pid" QA_LOG="$WORK/app.log"
HARNESS_PID=""
cleanup() {
  [ -f "$QA_PID_FILE" ] && kill "$(cat "$QA_PID_FILE")" 2>/dev/null
  [ -n "$HARNESS_PID" ] && kill "$HARNESS_PID" 2>/dev/null
  [ -n "$PROXY_PID" ] && kill "$PROXY_PID" 2>/dev/null
  wait 2>/dev/null
}
trap cleanup EXIT INT TERM

node e2e/harness/start.mjs --out "$ENV_FILE" --tmp "$WORK" --app-port "$APP_PORT" > "$WORK/harness.log" 2>&1 &
HARNESS_PID=$!
timeout 30 sh -c "until grep -q '\[harness\] ready' '$WORK/harness.log'; do sleep 0.3; done" || { cat "$WORK/harness.log"; exit 1; }

PROJECTS="${QA_PROJECTS:-desktop mobile}"
STATUS=0
for P in $PROJECTS; do
  # clean database + folders per project run, app restarted with the harness env
  scripts/qa-reset.sh "$APP_PORT" "$ENV_FILE" || { echo "qa-reset failed (see $QA_LOG)"; exit 1; }
  node -e 'for (const u of ["http://127.0.0.1:23750/__test/reset","http://127.0.0.1:18787/__test/reset","http://127.0.0.1:12526/__test/reset","http://127.0.0.1:18788/__test/reset"]) fetch(u).catch(()=>{})'
  ( set -a; . "$ENV_FILE"; set +a
    export DATABASE_URL="postgresql://${PGUSER:-postgres}@${PGHOST:-127.0.0.1}:${PGPORT:-5432}/${QA_DB:-mchost_qa}"
    QA_HARNESS=1 npx playwright test -c e2e/playwright.config.ts ${1:+"$1"} --project "$P" ) || STATUS=1
done
echo "logs: $WORK (app.log, harness.log)"
exit $STATUS
