# MONSTER WORLD — PROJECT_STATE.md  (updated 2026-12-19)

## Current milestone
M1 foundation: code-complete, LOCAL-tested. M2 island: server side done, client UI missing. **M3 progression: server side done (breeding, genetics, evolution, ascension, training), client UI missing.** M4–M6: not started (battle slice only).

## Evidence legend
IMPL = code exists · LOCAL = automated tests pass on local SQLite (D1-compatible shim, statements run serially) · CF = tested on real Cloudflare · TG = tested inside Telegram · NONE = untested

## Test results (`cd server && npm test`; 49 tests passed 8 repeated runs, 50th added after)
50/50 pass LOCAL: engine+service 11 · HTTP 13 · island/farm/placement/play 9 · milestone-1 (seed, auth, persistence, rate limits, audit, M3 routes) 8 · progression 9.
Covered: duplicate requests, parallel requests (hatch, harvest, collect, placement, settle, battle action, breed, evolve, ascend, training collect), insufficient resources, wrong owner, unfinished/expired timers, forged/stale/tampered auth, rollback consistency, restart persistence, published breeding odds (all 40x40 pairs sum to 100%, 100k-roll frequency check).
NOT covered: CF (none), TG (none), true parallel writes on D1, mobile layout / AR-EN rendering (client never opened), load, security review.

## Deployment & verification status (2026-12-19)  <<< READ THIS FIRST
| Item | Status |
|---|---|
| Deployed to Cloudflare (staging or production) | **NO.** Nothing has been deployed. My sandbox has no network (api.cloudflare.com unreachable), no wrangler, no Cloudflare credentials. |
| Capability test on real D1 | **NOT RUN** (same blocker). |
| D1 connectivity / operations after deploy | **NOT TESTED** on D1. Verified only on local SQLite. |
| Tested in Telegram / on a real phone | **NO.** The client has never been opened in any browser or Telegram. |
| Staging config (`[env.staging]`: separate worker + separate D1, DEV_AUTH only with secret DEV_KEY) | written, UNTESTED |
| `server/scripts/deploy-staging.sh` (non-destructive, creates NEW staging DB only) | written, bash syntax checked, never run |
| `server/scripts/smoke.mjs` (15 post-deploy checks incl. real-concurrency and constraint-mapping checks) | **validated LOCALLY**: 15/15 against the real Worker code over HTTP with the SQLite shim. This is NOT evidence about Cloudflare. |
| Mini App link | cannot exist until the user deploys; steps in docs/DEPLOY.md ("Open it inside Telegram") |
Remaining risks to resolve on real infra: (1) D1 constraint error text must match the substrings used in `atomicWith` (3 smoke checks target this); (2) JSON import attributes (`with { type: "json" }`) and `[assets] run_worker_first` need a recent wrangler: unverified bundling; (3) free-tier write limits vs rate-limit/audit writes; (4) real parallel-write behaviour.
User actions required: wrangler login; create a SEPARATE test bot; run `bash server/scripts/deploy-staging.sh`; send back `server/smoke-report.md` + staging URL; open the t.me link on a phone and report what happens.

## Bugs found by tests this session (all fixed)
1. Spending a resource whose row did not exist was a silent no-op (free decorations). Fixed: ensure-row + guarded UPDATE.
2. Flaky tests: random personality changed expected feed numbers. Fixed by pinning/accounting for personality; suite stable over repeated runs.
3. Seed generator broke on the new 'bred' egg type (caught because seed test + regenerate). Fixed.

## Status by system
| System | Status |
|---|---|
| Auth (Telegram initData), signed sessions, rate limits, audit log, security events | IMPL+LOCAL |
| Eggs/hatching (published odds, seeds logged), starter egg, hue + 0.5% shiny at hatch | IMPL+LOCAL |
| Habitat gold income (+happiness bonus, 8h cap), feeding, mood, 6 personalities with effects, play | IMPL+LOCAL (server only) |
| Farm (8 crops, storage cap, timers), 4 starter buildings + upgrades (timers, 2 builders, gates), 6 new buildings constructible at a chosen spot | IMPL+LOCAL (server only) |
| Island placement (grid, rotation, collision, move, 10 decorations, refund) | IMPL+LOCAL (server only) |
| **Breeding**: Breeding Center required, documented odds table (hybrid 15% if recipe, 2% rarity-up, rest split), sealed outcome, gene inheritance +/-5 and 3% +8 mutation, hue inheritance, shiny odds 1%/3%/10%, personality 70% inherited, 12h x (n+1) cooldown (cap 72h), max 5 breeds, cost gold+essence, history | IMPL+LOCAL |
| 10 hybrid species (stats = parent average, borrowed parent abilities) | IMPL+LOCAL (no hybrid evolutions/art/Arabic names yet) |
| **Evolution**: 2 stages x 30 monsters + Sunstag branch, needs level/friendship/evo materials, rare food for Legendary/Mythic, element affinity from training, collection record | IMPL+LOCAL (no new abilities per stage; no art/animation) |
| **Ascension** (5 stars: +4 level cap, +3% stats each, costs gold + materials, friendship gate) | IMPL+LOCAL |
| **Training Center** (1h sessions, slots by level, 300 XP/day cap per monster, element focus -> affinity) | IMPL+LOCAL |
| Battle: 1 active unit per side, damage/burn/lifesteal/heal_self; wins drop evo materials (100%) and essence (25%, seeded) | PARTIAL (needs 3v3 targeting, status effects, shields, synergies, bosses, history) |
| Client UI | PARTIAL (island list, hatchery, feed, wild battle only). NOTHING for farm, upgrades/build, placement, play, breeding, evolution, ascension, training |
| Deployment docs | docs/DEPLOY.md written; steps UNTESTED |
| Mine/Laboratory/Arena/Market/Research buildings: constructible but have NO gameplay yet | NONE |
| World map, regions, bosses, expeditions | NONE |
| Clans, wars, chat; friends, visits, gifts, referrals, leaderboards; marketplace, trading; events, world bosses; Guardian monsters | NONE (schema only) |
| Missions, achievements, login rewards, notifications, encyclopedia | NONE |
| Audio, animations, hatch/evolution cinematics, premium art | NONE (SVG kit v0) |
| Cron cleanup, backup restore drill, per-request anti-replay counter | NOT DONE |

## Files touched this session
db/schema.sql (v0.4), db/seed.sql (regenerated: 40 species, 5 egg types, 8 crops, 78 building levels), data/building_unlocks.json (new),
server/src/{data.js (new: builds hybrids), progression.js (new), island.js (build()), service.js (bred eggs, hue/shiny, drops, error map), engine.js (stars, hybrid-safe egg pools), worker.js (M3 routes)}, server/scripts/build-seed.mjs, server/test/{progression.mjs (new), util.mjs, http.mjs, m1.mjs, run.mjs}, server/package.json.

## Technical decisions
Backend stays Cloudflare Workers + D1. One atomic batch per mutation; rules enforced by constraints (CHECK, PK, UNIQUE, NOT NULL) inside the batch. Breeding outcome rolled and sealed at breeding time (visible odds beforehand, species hidden until hatch). Offspring species rarity is intrinsic to the species (rarity-up is an explicit 2% outcome). Hybrids use the primary element only in combat for now. Essence/evo-material faucet = battle drops (temporary; Mine/expeditions to replace).

## Blockers needing the user (my sandbox has no network) — see Deployment section above
1. Cloudflare: create D1, set secrets, deploy (docs/DEPLOY.md). 2. Run capability-test and send outputs. 3. Open the client in Telegram on a real Android phone and report problems.

## Next exact tasks
1. Client screens: farm, build/upgrade, island editor, play, breeding (with odds table), evolution/ascension, training; then browser/phone test.
2. M4: 3v3 battles with status effects/shields/passives/synergies, bosses, regions, expeditions, mission rewards.
3. M5: friends/visits, clans/wars, marketplace/trading, events, Guardians. M6: art, audio, perf, security review.

## All requested features checklist
Done server-side: eggs/odds, habitats income, feeding, personalities/happiness/play, farm, building construction/upgrades, island placement/decor, breeding + genetics + hybrids, evolution + branches, ascension, training, rate limits/audit.
Remaining: monster animations and monster-to-monster interactions, environmental preferences, hidden areas/legendary habitats/friend visits/island expansion areas, alternative hybrid discoveries beyond 10 + mutation visuals, hybrid evolutions, per-stage abilities, 3v3 + status effects + passives + shields + synergies + combined abilities + bosses + battle history, regions/resources/missions/regional bosses/expeditions, recipes/seasonal crops/processing/storage upgrades, Research Center + event buildings, building functions (mine, lab, arena, market), clans (ranks, permissions, chat, treasury, missions, 3 defenders), clan wars/seasons/anti-abuse, world bosses/events/community goals/leaderboards, friends/gifts/privacy/friendly battles/referrals, Guardian monsters, marketplace + trading, daily/weekly missions, achievements, login rewards, notifications, encyclopedia/collection book UI, art/audio/hatch+evolution sequences, cron cleanup, backup drill, load/security/mobile testing.

---
# HISTORY (previous content, kept)
# MONSTER WORLD — PROJECT_STATE.md
Last updated: 2026-12-18

## Phase
Phase 3 (vertical slice) — STARTED on the user's instruction ("continue, we'll test at the end"). Server core built and tested locally. Phase 2 platform test (Cloudflare) still NOT run: backend choice B1 remains unverified.

## Completed
- SPEC & PLAN v0.1 (Claude Doc "MONSTER WORLD — SPEC & PLAN v0.1")
- db/schema.sql v0.1 (full draft schema, validated: loads cleanly in SQLite)
- data/species.json v0.1 (30 launch monsters, draft stats, Arabic names for review)
- capability-test/ (Worker + D1 test harness, not yet deployed or run)
- data/abilities.json v0.1 (60 stage-1 abilities, draft numbers)
- docs/api-spec.md v0.1 (endpoint list, conventions, security checklist)
- docs/art-kit-style-guide.md v0.1 (palette, layers, animation, budgets)
- data/evolutions.json v0.1 (stage 2/3 requirements for 30 monsters, Arabic names pending)
- data/hybrids.json v0.1 (10 hybrid species + recipes, abilities and Arabic names pending)
- data/building_levels.json v0.1 (10 buildings, cost/time curves)
- docs/economy-sim.md v0.1 (assumption-based pacing check; found and proposed a fix for the food-consumption inconsistency in the GDD)

## Pending
- Run capability test and report results (auth, atomic batch, idempotency, race, latency, cron)
- Decide backend (B1 vs fallback) from real results
- Stage 2/3 abilities, Arabic names for evolutions/hybrids, GDD correction for food values (1 unit = 5 satiety), real balance after prototype telemetry
- Phase 3 prototype (vertical slice), then milestones M1–M8

## Implementation status
No game code. Nothing deployed. Nothing tested on a real platform yet.

## Known bugs
None known. Untested: schema on real D1, JS on real Workers runtime (only syntax-checked locally if node available).

## Technical decisions (proposed, not final)
Telegram Mini App; Cloudflare Workers + D1 pending test; server-authoritative engine; lazy server-time timers;
one conditional D1 batch per mutation + CHECK constraints + idempotency keys; SVG art kit; async PvP/clan wars; no payments.

## Open decisions
A art (A1 assumed) · B backend (B1 assumed) · C Arabic names · D launch scope · E payments (none) · F expected player scale (not given)

## Next tasks
1. User runs capability-test and sends outputs
2. Analyze results, confirm backend
3. Finish Phase 2 docs, get approval, then start Phase 3

## Phase 3 progress (2026-12-18)
**Built + tested locally (11/11 tests pass, `cd server && npm test`, Node 22 built-in SQLite via a D1-compatible shim):**
- server/src/engine.js: seeded RNG, published egg odds, stats, XP curve, element chart, 1v1 battle round engine
- server/src/service.js: createUser (free starter egg), state, buyEgg, hatch (logged seed/roll), habitat gold income (Dragon-Mania-style, paid inside the batch, 8h cap), feed, startBattle, battleAct (wild, Sunpetal Isle)
- Guards proven by tests: idempotent retries, no negative balances, hatchery capacity inside the batch, one monster in one battle, rewards paid once, concurrent double-hatch / double-act / double-collect rejected
- schema v0.2: monsters.collect_ts, monster_locks, battle_rewards, eggs.slot NOT NULL + unique index

**Known limitations (honest list):**
- NOT tested on real Cloudflare D1. The local shim runs statements one at a time, so true parallel-write behavior and D1's exact error messages (used to map errors) are unverified.
- No HTTP layer, no initData auth wiring, no client UI yet (next).
- Battle: 1 active unit per side with auto-switch; only damage, burn, lifesteal and heal_self effects work; other ability effects (stun, freeze, shields, buffs, AoE) are ignored. Enemy AI is basic. Abandoned battles only free their locks after expiry (15 min).
- Feeding gives satiety only (no capped growth XP yet). Habitat capacity not limited by building level. Breeding, farm, buildings, expeditions, clans, market: not built.
- Species stats/odds/economy are drafts.

## Design addendum: "Dragon Mania Legends"-style direction (genre inspiration only)
Added: monsters placed in habitats earn gold over time, tapped to collect (done); egg -> hatch -> feed -> level loop; island-builder presentation. All art, names and designs stay original; no assets or creatures copied.

## Next tasks
1. Playable Mini App client (island + habitats with tap-to-collect, hatchery, feeding, battle screen) wired to the real API
2. HTTP router + initData auth; deploy and run capability test on real Cloudflare
3. Farm, buildings with timers, breeding, remaining systems per milestones

## Phase 3 progress, part 2 (2026-12-18)
**Built:** server/src/worker.js (HTTP router, Telegram initData validation, signed 7-day session tokens, dev login only when DEV_AUTH=1), server/wrangler.toml, client/index.html (Arabic RTL + English; island with habitats and tap-to-collect, feeding, hatchery with server-time countdown and published odds, wild battle with abilities, SVG creature kit v0).
**Tested:** HTTP layer 12/12 locally (`node --no-warnings server/test/http.mjs`): forged initData, tampered/missing token, dev-login lock, hatch/feed/battle over HTTP, 409 on locked monster, insufficient gems.
**NOT tested:** the client was only syntax-checked. It has never been opened in a browser or Telegram, so layout, RTL rendering, animations and touch behavior are unverified. Nothing deployed. No rate limiting yet. Session tokens are stateless (no server-side revoke).
**Next:** deploy (D1 + secrets), open in Telegram on a real Android phone, fix what breaks, run the capability test, then farm + buildings.
