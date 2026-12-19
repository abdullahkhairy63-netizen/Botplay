# MONSTER WORLD — API spec v0.1 (DRAFT)

## Conventions
- Base: `https://<worker>/api/v1`. JSON only. Auth: `Authorization: Bearer <session>` from `POST /auth/telegram` (server validates Telegram `initData` HMAC + `auth_date`).
- Every mutating call (POST/PUT/DELETE) requires `Idempotency-Key: <uuid>`; a retry returns the stored result and never applies twice.
- Replay protection: header `X-Counter` (monotonic per session) + server timestamp window.
- Errors: `{ "error": "code", "message": "...", "retry_after"?: s }`. Codes: `unauthorized, forbidden, not_found, invalid, insufficient_resources, locked, cooldown, rate_limited, conflict, maintenance`.
- Pagination: `?limit=<=50&cursor=<opaque>` → `{ items, next_cursor }`. Explicit fields only; responses include server `now` so the client never uses its own clock.
- Rate classes: **R1** read 120/min · **R2** write 40/min · **R3** sensitive (hatch, breed, trade, market, chat) 10/min · **R4** auth 10/min/IP.
- The client NEVER sends: prices, rewards, stats, damage, timestamps, owner ids. Only action ids and chosen target ids.

## Endpoints
| Group | Method + path | Purpose | Class |
|---|---|---|---|
| Auth | POST /auth/telegram | validate initData, create/load account, issue session | R4 |
| Me | GET /me · GET /me/state | profile, resources, timers, notifications badge | R1 |
| Me | PUT /me/settings | language, notification toggles, quiet hours | R2 |
| Island | GET /island · POST /island/buildings/{b}/upgrade · POST /island/buildings/{b}/collect | view, start upgrade, collect production | R1/R2 |
| Farm | GET /farm · POST /farm/plant · POST /farm/harvest · POST /farm/expand | plots, plant (slot+crop), harvest ready slots | R2 |
| Kitchen | POST /kitchen/cook | recipes | R2 |
| Monsters | GET /monsters · GET /monsters/{id} | list (filter/sort), detail | R1 |
| Monsters | POST /monsters/{id}/feed · /train · /evolve · /ascend · /rename · /heal | care actions | R2 |
| Eggs | GET /eggs · GET /eggs/odds · POST /eggs/buy · POST /eggs/{id}/incubate · POST /eggs/{id}/hatch | odds public, buy, hatch (server RNG + hatch_log) | R3 |
| Breeding | GET /breeding/preview?a=&b= · POST /breeding/start · POST /breeding/{id}/collect · GET /breeding/history | documented odds preview, atomic breed | R3 |
| World | GET /world · GET /world/regions/{r} · POST /world/regions/{r}/guardian | map, progress, guardian | R1/R2 |
| Expeditions | GET /expeditions · POST /expeditions/start · POST /expeditions/{id}/claim | sealed loot, idempotent claim | R2 |
| Battle | POST /battle/start {mode, team, target} · GET /battle/{id} · POST /battle/{id}/action {ability\|swap\|item} · POST /battle/{id}/surrender | server-authoritative turns | R2 |
| PvP | GET /pvp/opponents · PUT /pvp/defense · GET /pvp/history · GET /pvp/ranking | async ladder | R2 |
| Missions | GET /missions · POST /missions/{id}/claim · GET /achievements · POST /achievements/{id}/claim · POST /login/claim | progress and claims | R2 |
| Social | GET /friends · POST /friends/request · POST /friends/{id}/accept · GET /players/{id} · GET /players/{id}/island · POST /friends/{id}/gift | friends, visit | R2 |
| Clan | POST /clans · GET /clans/search · GET /clans/{id} · POST /clans/{id}/join · POST /clans/leave | create/find/join | R3 |
| Clan | GET/POST /clans/{id}/chat · POST /clans/{id}/donate · POST /clans/{id}/withdraw · PUT /clans/{id}/defenders · PUT /clans/{id}/members/{u}/rank · POST /clans/{id}/invite | chat, treasury, defenders, ranks (permission checked) | R3 |
| War | GET /war/current · POST /war/attack · GET /war/history · GET /clans/ranking | async war attacks | R2 |
| Market | GET /market · POST /market/list · POST /market/{id}/buy · POST /market/{id}/cancel · GET /market/history | escrow + atomic buy | R3 |
| Trade | POST /trades · PUT /trades/{id}/items · POST /trades/{id}/confirm · POST /trades/{id}/cancel | two-sided confirm, any change resets confirms | R3 |
| Store | GET /store · POST /store/buy | gold/gem items only (no real money) | R2 |
| Leaderboards | GET /leaderboards/{board} | cached, refreshed by cron | R1 |
| Reports | POST /report | report player/chat/bug | R3 |
| Webhook | POST /tg/webhook | bot commands, deep links (secret-token verified) | – |
| Admin | /admin/* | separate credential, audit-logged, not in client bundle | – |

## Security checklist per mutating endpoint
1. session valid + user `status = active` · 2. counter/nonce · 3. rate limit · 4. schema validation · 5. ownership + state-lock check inside the same batch · 6. one conditional D1 batch (CHECK constraints abort over-spend) · 7. idempotency row · 8. ledger + activity log · 9. anomaly counters → `security_events`.
