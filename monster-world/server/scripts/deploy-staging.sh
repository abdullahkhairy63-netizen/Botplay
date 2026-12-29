#!/usr/bin/env bash
# STAGING deploy for MONSTER WORLD. Run on YOUR machine/Termux after `wrangler login`. STATUS: written but NOT yet run on real Cloudflare.
# Safe by design: only touches the "staging" worker and a NEW database named monster-world-staging. It never edits production config,
# never drops/deletes anything, and only loads schema+seed into a staging DB that has no tables yet.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v wrangler >/dev/null || { echo "Install wrangler first: npm i -g wrangler && wrangler login"; exit 1; }
if grep -q PUT_STAGING_ID_HERE wrangler.toml; then
  echo ">> creating NEW staging D1 database (separate from production)"
  OUT=$(wrangler d1 create monster-world-staging); echo "$OUT"
  ID=$(echo "$OUT" | grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1)
  [ -n "$ID" ] || { echo "Could not read database_id. Paste it over PUT_STAGING_ID_HERE in wrangler.toml, then rerun."; exit 1; }
  sed -i.bak "s/PUT_STAGING_ID_HERE/$ID/" wrangler.toml && echo ">> wrote staging database_id into wrangler.toml (backup: wrangler.toml.bak)"
fi
HAS=$(wrangler d1 execute monster-world-staging --remote --env staging --json --command "SELECT name FROM sqlite_master WHERE type='table' AND name='users'" | grep -c '"users"' || true)
if [ "$HAS" = "0" ]; then
  echo ">> empty staging DB: loading schema + seed"
  wrangler d1 execute monster-world-staging --remote --env staging --file=../db/schema.sql
  wrangler d1 execute monster-world-staging --remote --env staging --file=../db/seed.sql
else echo ">> staging DB already initialised: leaving data untouched"; fi
EXIST=$(wrangler secret list --env staging 2>/dev/null || true)
for S in BOT_TOKEN SESSION_SECRET; do echo "$EXIST" | grep -q "\"$S\"" || { echo ">> set secret $S (use the existing @Dictator6bot token for BOT_TOKEN (this Worker does not setWebhook))"; wrangler secret put "$S" --env staging; }; done
if echo "$EXIST" | grep -q '"DEV_KEY"'; then read -rsp ">> DEV_KEY already set. Type it again for the smoke test (or leave empty to skip): " DK; echo
else read -rsp ">> choose a long random DEV_KEY (staging smoke-test password): " DK; echo; printf %s "$DK" | wrangler secret put DEV_KEY --env staging; fi
echo ">> deploying to STAGING"; wrangler deploy --env staging
read -rp ">> paste the https://monster-world-staging.<you>.workers.dev URL printed above: " URL
[ -n "${DK:-}" ] && node --no-warnings scripts/smoke.mjs "$URL" "$DK" | tee smoke-report.md || echo "smoke test skipped"
