# MONSTER WORLD

Fantasy monster collection / breeding / island game delivered as a Telegram Mini App (Arabic RTL + English LTR).
Backend: Cloudflare Workers + D1 (SQLite). Frontend: single-file Mini App. **Read `PROJECT_STATE.md` first**: it says exactly what is built, tested, and not yet verified.

## Layout
- `client/index.html`: Mini App (island, hatchery, feeding, wild battle). No farm/build/breeding UI yet.
- `server/src/`: `worker.js` (HTTP + auth + rate limits), `service.js`, `island.js`, `progression.js`, `engine.js`, `data.js`
- `server/test/`: automated tests (`cd server && npm test`, Node 22+, no dependencies)
- `server/scripts/`: `build-seed.mjs`, `deploy-staging.sh`, `smoke.mjs`
- `db/schema.sql`, `db/seed.sql` (generated: `npm run seed`)
- `data/`: species, abilities, evolutions, hybrids, crops, decorations, building levels/unlocks (JSON)
- `capability-test/`: standalone Worker to measure real D1 behaviour
- `docs/`: API spec, art-kit guide, economy simulation, `DEPLOY.md`

## Quick start
```
cd server && npm test            # 50 local tests
bash scripts/deploy-staging.sh   # staging only; see docs/DEPLOY.md
```
Secrets (BOT_TOKEN, SESSION_SECRET, DEV_KEY) are set with `wrangler secret put` and are never stored in this repo.
