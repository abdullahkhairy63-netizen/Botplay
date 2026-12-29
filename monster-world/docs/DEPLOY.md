# MONSTER WORLD: deployment & operations (status: NOT YET DEPLOYED, steps untested on real Cloudflare)

## One-time setup
1. `cd server && npm i -g wrangler && wrangler login`
2. `wrangler d1 create monster-world` -> paste `database_id` into `server/wrangler.toml`.
3. Init DB (schema then seed): `wrangler d1 execute monster-world --remote --file=../db/schema.sql` then `--file=../db/seed.sql`
   (re-generate seed after editing /data: `npm run seed`).
4. Secrets (never commit): `wrangler secret put BOT_TOKEN` and `wrangler secret put SESSION_SECRET` (long random string). Do NOT set DEV_AUTH in production.
5. `wrangler deploy`, then connect the existing `@Dictator6bot` using its group-menu deep link and `/monster` command (see staging instructions below).
6. Smoke test from Telegram on a real phone; then run `capability-test/` (see its README) to measure real D1 latency, concurrency and cron.

## Automatic production deployment from `main`
The repository now includes `.github/workflows/deploy-monster-world.yml`. After the feature PR is merged, every push to `main` that changes `monster-world/**` (or this workflow) will:
1. Apply the additive D1 migrations to the existing `monster-world` database.
2. Deploy the `botplay` Worker and the Telegram Mini App static assets.

One-time GitHub Actions secrets required in the repository:
- `CLOUDFLARE_API_TOKEN`: Cloudflare API token with Workers Scripts Edit, D1 Edit, and Account Settings Read permissions.
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare account ID.

Set these in GitHub repository Settings → Secrets and variables → Actions. Never put either value in source files or chat. Existing Worker secrets `BOT_TOKEN` and `SESSION_SECRET` remain stored in Cloudflare and are not replaced by this workflow.

The production D1 migrations directory is configured as `../db/migrations`. Arena modes are stored using the existing allowed `pvp` DB enum while the exact `arena` / `arena_3v3` mode is kept in the battle state, avoiding a destructive table rebuild.

## Cron (optional, later)
Add `[triggers] crons = ["0 * * * *"]` and a `scheduled()` handler to purge expired `idempotency_keys`, old `rate_limit_counters`, expired `monster_locks`. (Not implemented yet.)

## Backups
- D1 Time Travel gives point-in-time restore (retention depends on plan; verify in the dashboard): `wrangler d1 time-travel info monster-world`.
- Manual export before every release: `wrangler d1 export monster-world --remote --output=backup-$(date +%F).sql` and keep it in a PRIVATE place.
- Restore drill (must be done once before launch): create a scratch D1, `wrangler d1 execute <scratch> --remote --file=backup.sql`, run a read-only sanity query.

## Known deployment risks
- Free-tier daily write limits cap player count (measure with capability test). Rate limiting for sensitive actions costs 1 extra D1 write each.
- Error-message mapping in `atomicWith` relies on SQLite constraint text; confirm on real D1 (test: double-hatch, overspend, overlapping placement).

---
# STAGING deployment + verification (use this first; production stays untouched)
Status: scripts written; **never run on real Cloudflare yet** (my sandbox has no network and no Cloudflare credentials).

## What I need from YOU (only you can do these, they use your accounts)
1. A Cloudflare account and `wrangler login` on your machine/Termux.
2. Use the existing `@Dictator6bot` token for `BOT_TOKEN`. MONSTER WORLD only validates Telegram Mini App `initData`; it does not call `setWebhook`, so it will not replace the bot's current webhook. Never paste the token into chat or commit it.
3. Run `cd server && bash scripts/deploy-staging.sh` (creates a NEW empty D1 `monster-world-staging`, loads schema+seed only if empty, sets secrets, deploys the `staging` worker, then runs the smoke test).
4. Send me `server/smoke-report.md` (the table) and the staging URL.
Also run `capability-test/` (its README) if you want raw D1 latency/concurrency numbers.

## What the smoke test checks on the real deployment (15 checks)
public data · forged login rejected · wrong DEV_KEY rejected · D1 write+read · atomic hatch · duplicate hatch -> 409 · idempotent retry charges once · overspend rejected · plot UNIQUE mapping · decoration-without-stock rejected · **8 parallel purchases -> exactly 2 succeed** · persistence on re-login · battle turn · rate limit 429 · /api/state latency.
The three constraint-mapping checks matter most: they prove the error-message handling in `atomicWith` works with real D1 (verified only on local SQLite so far).

## Open it inside Telegram (after staging is green)
1. Set the non-secret `MONSTER_WORLD_URL` variable on the existing `dictator6bot` Worker to the staging URL (`https://...workers.dev`). Keep its existing `BOT_TOKEN` and `WEBHOOK_SECRET` unchanged.
2. In the same bot, open the group `العاب` menu and tap **🐉 MONSTER WORLD**, or open the bot privately and send `/monster`.
3. The bot replies with a Telegram Web App button. Open it on your phone and tell me exactly what you see. I will only mark "tested in Telegram / on a real phone" after you report a real run.
Staging has `DEV_AUTH=1` but a dev login also needs the secret `DEV_KEY`, so strangers cannot log in as arbitrary users. Do NOT copy `DEV_AUTH` to production.
