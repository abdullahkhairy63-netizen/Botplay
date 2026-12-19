// Builds the runtime data bundle (base species + derived hybrid species) from the JSON files. Used by Worker, seed script and tests.
export function buildData(raw) {
  const by = Object.fromEntries(raw.species.map(s => [s.id, s]));
  const hy = raw.hybrids.hybrids.map(h => ({ id: h.id, en: h.en, ar: h.ar ?? h.en, el: h.el, el2: h.el2, r: h.r, role: "hybrid", s: h.s, hybrid: true, fav: h.fav, dis: h.dis, hab: "Hybrid Grove",
    ab: [by[h.parents[0]].ab[0], by[h.parents[1]].ab[1]] }));
  return { species: [...raw.species, ...hy], abilities: raw.abilities, crops: raw.crops, buildingLevels: raw.buildingLevels, recipes: raw.hybrids.recipes, evolutions: raw.evolutions, unlocks: raw.unlocks, decorations: raw.decorations };
}
