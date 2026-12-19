# Development update — 2026-12-19

- Fixed the local SQLite D1 shim for numbered placeholders (?1, ?2, ...).
- Exposed crop/build catalogs from /api/data and added authenticated GET /api/training/jobs.
- Added client feature screens for monsters, farm, construction/upgrades, breeding, and training.
- Wired play, planting/harvesting, building, breeding, evolution, ascension, and training actions to the existing API.
- Added HTTP assertions for the new catalogs and training jobs route.
- Player state now includes monster stars and breeding cooldown fields.

## Verification
- Node.js 22.16.0: 52/52 local tests passed.
- Client and server JavaScript syntax checks passed.
- Expanded ZIP integrity check passed.

## Not verified
Cloudflare Workers/D1, Telegram Mini App on a physical device, true D1 parallel writes, load, full security review, backup/restore.
No production deployment; main remains untouched.
