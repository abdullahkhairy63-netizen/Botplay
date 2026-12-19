# MONSTER WORLD

Fantasy monster collection, breeding, and island game delivered as a Telegram Mini App (Arabic RTL + English LTR).

Backend: Cloudflare Workers + D1 (SQLite). Frontend: lightweight mobile web client.

## Current client screens
- Island / habitats, collect gold, feed and play with monsters
- Hatchery and published egg odds
- Wild battle
- Monster collection with evolution and ascension actions
- Farm: plant and harvest crops
- Buildings: construction and upgrades
- Breeding
- Training sessions and collection

## Layout
- `client/`: Telegram Mini App
- `server/src/`: Worker API, game engine, island and progression systems
- `server/test/`: automated tests (Node.js 22+, no npm dependencies)
- `server/scripts/`: seed generation, staging deploy and smoke test
- `db/`: schema and generated seed
- `data/`: species, abilities, evolutions, hybrids, crops, decorations, building levels/unlocks
- `capability-test/`: standalone Worker to measure real D1 behaviour
- `docs/`: API spec, deployment guide, art-kit guide, economy notes, changelog

## Local verification
```sh
cd server
npm test
```
Expected current result: **52/52 tests pass** on Node.js 22.

## Staging only
Read `PROJECT_STATE.md` and `docs/DEPLOY.md` first. Use a separate Cloudflare D1 database and a separate Telegram test bot. The staging deployment script has not yet been run against the user's Cloudflare account.

Secrets (`BOT_TOKEN`, `SESSION_SECRET`, staging-only `DEV_KEY`) must be set with `wrangler secret put`; never commit them.

## Not yet verified
Real Cloudflare D1 concurrency and error mapping, Telegram rendering on a physical Android device, production load, full security review, and backup/restore drill. Nothing has been deployed to production.
