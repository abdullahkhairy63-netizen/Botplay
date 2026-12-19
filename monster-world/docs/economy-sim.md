# Economy sanity simulation v0.1 (assumption-based, NOT measured)

Purpose: check that the first-week pacing in the GDD is plausible before balancing with real play data.

## Assumptions
- Casual = ~10 min/day: 12 wild wins x 40 gold, daily missions 300, mine 200. Active = ~30 min/day: 30 wins, missions 450, mine 400, sales 150.
- Daily spending priority: seeds 270 (6 plots x 3 plantings x 15), 1 Wild Egg (200), the rest saved for the upgrade queue.
- Upgrade costs from the GDD growth rule (x1.5 per level); queue costs are placeholders.

## Casual player
- Daily income: **980 gold**; after seeds + 1 egg: **510 gold/day** saved.
- Upgrade queue finished on: Hatchery L2 (day 1), Farm L2 (day 2), Mine L2 (day 4), Habitat L2 (day 5), Training L2 (day 7), Hatchery L3 (day 9), Farm L3 (day 10)

## Active player
- Daily income: **2200 gold**; after seeds + 1 egg: **1730 gold/day** saved.
- Upgrade queue finished on: Hatchery L2 (day 1), Farm L2 (day 1), Mine L2 (day 1), Habitat L2 (day 2), Training L2 (day 3), Hatchery L3 (day 3), Farm L3 (day 3)

- Food need, 5 monsters (decay 1 satiety/h, 1 food unit = 5 satiety at neutral preference): **~24 units/day**
- Food need, 10 monsters (decay 1 satiety/h, 1 food unit = 5 satiety at neutral preference): **~48 units/day**
- Food need, 20 monsters (decay 1 satiety/h, 1 food unit = 5 satiety at neutral preference): **~96 units/day**

## Findings
1. **Inconsistency found in the GDD:** it says 10 monsters need 60-100 food/day. With decay 1/h that only holds if one food unit restores ~2.5-4 satiety. Proposed fix: **1 unit = 5 satiety (neutral), favorite = 10, disliked = 2.5** -> 10 monsters ~ 48 units/day. A 6-plot farm yields ~100+ units/day if visited 3 times, so early food is comfortable and pressure grows with collection size, as intended.
2. Casual income (~980 gold/day) matches the 600-1,000 target; active players earn ~2x, not 5x (healthy, no extreme gap).
3. Everything above must be re-run with real telemetry after the prototype. No number here is final.

## Building pacing (v0.1, flat income, gold only)
| Target | Total gold | Casual days (510/day) | Active days (1,730/day) |
|---|---|---|---|
| all buildings to L3 | 18,000 | 35 | 10 |
| all buildings to L5 | 58,490 | 115 | 34 |
| all buildings to L8 | 231,630 | 454 | 134 |
| all buildings to L10 | 334,130 | 655 | 193 |

Serial construction time to L5 for all 10 buildings: ~6 h (about 3 h with 2 builders). Island-level gates and material costs (essence from L4) slow this further; income should also grow with progress, so treat the day counts as rough bounds.

**Findings (corrected after seeing the numbers):**
1. The placeholder queue earlier in this file was far too cheap (casual cleared it in 10 days, active in 3).
2. The GDD curve (x1.5 per level) applied to all 10 buildings is now too expensive under flat income: ~115 casual days to bring every building to L5, ~655 to L10. Real income grows with progress (mine, higher regions, PvP), so this is an upper bound, but it signals the curve needs softening.
3. Construction time is small next to gold cost (~6 h serial to L5), so timers are not the real gate; gold is. Candidate tuning for Phase 3 testing: cost growth x1.35 for levels 2-5, income growth hooks (mine and market scale with level), and longer timers on levels 4+ so waiting feels meaningful.
4. None of this is final. The right values come from telemetry on the prototype, not from this simulation.
