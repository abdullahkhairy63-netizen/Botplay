# MONSTER WORLD — Art kit style guide v0.1 (DRAFT, option A1: modular SVG)

**Look:** warm storybook fantasy; soft gradients, thick readable silhouettes, big eyes, gold-trimmed parchment/wood UI. Original designs only; no reference to existing franchises.

## Element palette (primary / secondary / glow)
| Element | Primary | Secondary | Glow / particle |
|---|---|---|---|
| Fire | #E8503A | #FFB347 | embers |
| Water | #2F8FE0 | #8FD8F2 | bubbles |
| Earth | #9A6B3F | #6E8B3D | dust, pebbles |
| Air | #8FD3C8 | #E9F7F4 | swirls |
| Electric | #F4C20D | #6A5CFF | sparks |
| Ice | #9CD8F5 | #E6F6FF | snow |
| Nature | #4CAF50 | #C5E063 | leaves |
| Shadow | #5B3F8C | #1E1630 | wisps |
| Light | #FFE08A | #FFFFFF | motes |
| Arcane | #C04BD6 | #4FD1C5 | runes |
Rarity frame: Common grey · Uncommon green · Rare blue · Epic purple · Legendary gold · Mythic animated rainbow-gold. Never rely on color alone (icon + label too).

## Creature construction
Layers (each a separate `<g>`): shadow · back-limb · tail · body · belly pattern · front-limb · head · ears/horns/crest · eyes · mouth · element aura. Palette variables (`--c1 --c2 --glow`) allow recolors and hybrids.
Silhouette by role: tank = wide/low · striker = forward lean · speedster = slim/long · healer = round/soft · assassin = angular · mage = tall with floating parts · support = symmetrical with halo/accessory.
Evolution: stage 2 adds/enlarges a part (horns, wings, crest) + new accent; stage 3 adds aura and a distinct silhouette change.

## Animation (CSS transforms/opacity only)
idle breathing 2–3 s loop · blink random 3–6 s · attack lunge 300 ms · hurt shake 200 ms · faint fade 500 ms · hatch: shake → crack → burst → reveal (skippable). Reduced-effects mode: static poses, no particles.

## Budgets
Creature SVG ≤ 12 KB (≤ 6 KB gzip) · UI icon ≤ 1.5 KB · first load ≤ 1.5 MB · particle count ≤ 40 · 60 fps on 2 GB RAM Android.

## RTL
Mirror layout and directional icons via logical CSS; creatures are NOT mirrored. Arabic UI font with real weights; numerals per user setting.
