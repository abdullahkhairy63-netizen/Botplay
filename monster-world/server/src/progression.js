// Milestone 3: breeding (documented odds), genetics, evolution + branches, ascension, training center. All writes = one atomic batch.
import { GameError, atomicWith } from "./service.js";
import { RARITIES, rngFrom, randSeed, rollBp, addXp, levelCap, happinessNow, PERSONALITIES } from "./engine.js";
import { inheritPhenotype } from "./phenotype.js";

const uid = () => crypto.randomUUID(), ELEMENTS = ["Fire", "Water", "Earth", "Air", "Electric", "Ice", "Nature", "Shadow", "Light", "Arcane"];
const SLOT = (table, cap) => `(SELECT MIN(n) FROM (SELECT 1 n UNION SELECT 2 UNION SELECT 3) WHERE n <= ${cap} AND n NOT IN (SELECT slot FROM ${table} WHERE user_id = ?1 AND done = 0))`;
const INCUBATION = { Common: 6, Uncommon: 8, Rare: 12, Epic: 16, Legendary: 24, Mythic: 24 }, rIdx = r => RARITIES.indexOf(r);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createProgression(db, { species, recipes = [], evolutions = [] }) {
  const bySp = Object.fromEntries(species.map(s => [s.id, s])), atomic = (...a) => atomicWith(db, ...a);
  const rec = Object.fromEntries(recipes.map(r => [r.parent_a + "|" + r.parent_b, r]));
  const ledger = (u, type, delta, reason, ref, now) => db.prepare("INSERT INTO ledger (user_id,type,delta,reason,ref_id,created_at) VALUES (?,?,?,?,?,?)").bind(u, type, delta, reason, ref ?? null, now);
  const spend = (u, type, n) => [db.prepare("INSERT OR IGNORE INTO resources (user_id,type,amount) VALUES (?,?,0)").bind(u, type), db.prepare("UPDATE resources SET amount = amount - ? WHERE user_id = ? AND type = ?").bind(n, u, type)];
  const own = async (u, id) => { const m = await db.prepare("SELECT * FROM monsters WHERE id = ? AND owner_id = ?").bind(id, u).first(); if (!m) throw new GameError("not_found"); return m; };
  const blevel = async (u, b) => (await db.prepare("SELECT level FROM buildings WHERE user_id = ? AND building = ?").bind(u, b).first())?.level ?? 0;

  // Published, deterministic, identical for every player: the outcome table for a pair of species.
  function breedTable(a, b) {
    const A = bySp[a], B = bySp[b], pair = [a, b].sort().join("|"), hy = rec[pair]?.chance_bp ?? 0, top = Math.max(rIdx(A.r), rIdx(B.r)) + 1;
    const cand = top <= 4 ? species.filter(s => !s.hybrid && rIdx(s.r) === top && [A.el, B.el].includes(s.el)) : [], up = cand.length ? 200 : 0;
    const t = {}; const add = (id, bp) => { if (bp > 0) t[id] = (t[id] || 0) + bp; };
    if (hy) add(rec[pair].result, hy);
    const per = Math.floor(up / Math.max(1, cand.length)); cand.forEach(c => add(c.id, per));
    const rest = 10000 - hy - per * cand.length; if (a === b) add(a, rest); else { add(a, Math.floor(rest / 2)); add(b, rest - Math.floor(rest / 2)); }
    return t;
  }
  function checkParent(m, now) {
    const sp = bySp[m.species_id];
    if (m.state !== "idle") throw new GameError("monster_busy"); if (m.stage < 2 || m.level < 15) throw new GameError("parent_not_ready");
    if (sp.r === "Mythic") throw new GameError("not_breedable"); if (m.breed_count >= 5) throw new GameError("breed_limit"); if (m.breed_ready_at > now) throw new GameError("cooldown");
  }

  return {
    breedTable, odds: (a, b) => Object.entries(breedTable(a, b)).map(([species, bp]) => ({ species, bp })),

    async breed(userId, { a, b, key }, now) {
      if (a === b) throw new GameError("invalid_pair"); const [A, B] = [await own(userId, a), await own(userId, b)];
      if (!(await blevel(userId, "breeding_center"))) throw new GameError("building_required"); checkParent(A, now); checkParent(B, now);
      const seed = randSeed(), rng = rngFrom(seed), table = breedTable(A.species_id, B.species_id), [sid] = rollBp(table, rng), sp = bySp[sid];
      const gene = (x, y) => clamp(Math.round((x + y) / 2) + Math.floor(rng() * 11) - 5 + (rng() < 0.03 ? 8 : 0), 0, 31);
      const genes = { vigor: gene(A.gene_vigor, B.gene_vigor), might: gene(A.gene_might, B.gene_might), guard: gene(A.gene_guard, B.gene_guard), swift: gene(A.gene_swift, B.gene_swift) };
      const personality = rng() < 0.7 ? [A, B][Math.floor(rng() * 2)].personality : PERSONALITIES[Math.floor(rng() * PERSONALITIES.length)];
      const hue = clamp(Math.round((A.hue + B.hue) / 2) + Math.floor(rng() * 17) - 8, -30, 30), shiny = rng() < (A.shiny && B.shiny ? 0.1 : A.shiny || B.shiny ? 0.03 : 0.01) ? 1 : 0;
      const phenotype = inheritPhenotype(seed + ":offspring", A, B, genes, sp.el, sp.el2);
      const tier = Math.max(rIdx(bySp[A.species_id].r), rIdx(bySp[B.species_id].r)) + 1, gold = 300 * tier, essence = 2 * tier, eid = uid(), ready = now + INCUBATION[sp.r] * 3600;
      const cd = m => now + Math.min(72, 12 * (m.breed_count + 1)) * 3600;
      const st = [...spend(userId, "gold", gold), ledger(userId, "gold", -gold, "breed", eid, now), ...spend(userId, "essence", essence), ledger(userId, "essence", -essence, "breed", eid, now)];
      for (const m of [A, B]) st.push(db.prepare("INSERT INTO breed_guard (monster_id,n) VALUES (?,?)").bind(m.id, m.breed_count + 1),
        db.prepare("UPDATE monsters SET breed_count = breed_count + 1, breed_ready_at = ? WHERE id = ? AND owner_id = ?").bind(cd(m), m.id, userId));
      st.push(db.prepare("INSERT INTO eggs (id,owner_id,egg_type,ready_at,slot,created_at,parent_a,parent_b,sealed) VALUES (?2,?1,'bred',?3,(SELECT MIN(n) FROM (SELECT 1 n UNION SELECT 2) WHERE n NOT IN (SELECT slot FROM eggs WHERE owner_id = ?1 AND hatched = 0)),?4,?5,?6,?7)")
        .bind(userId, eid, ready, now, a, b, JSON.stringify({ seed, species: sid, genes, personality, hue, shiny, phenotype })),
        db.prepare("INSERT INTO breeding_log (owner_id,parent_a,parent_b,egg_id,seed,result_species,result_rarity,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(userId, a, b, eid, seed, sid, sp.r, now));
      return atomic(userId, key, { eggId: eid, readyAt: ready, cost: { gold, essence } }, st, now);   // the species stays sealed until the egg hatches
    },

    evolutionOptions: m => evolutions.filter(e => e.species === m.species_id && e.stage === m.stage + 1),
    async evolve(userId, { monsterId, path = "default", key }, now) {
      const m = await own(userId, monsterId); if (m.state !== "idle") throw new GameError("monster_busy"); const to = m.stage + 1;
      const e = evolutions.find(x => x.species === m.species_id && x.stage === to && x.path === path); if (!e) throw new GameError("no_evolution");
      if (m.level < e.level_req) throw new GameError("level_too_low"); const c = e.condition || {}; if ((c.min_friendship ?? 0) > m.friendship) throw new GameError("friendship_too_low");
      if (c.element_affinity) { const a = await db.prepare("SELECT points FROM monster_affinity WHERE monster_id = ? AND element = ?").bind(m.id, c.element_affinity).first(); if ((a?.points ?? 0) < 3) throw new GameError("affinity_too_low"); }
      const st = [...spend(userId, "evo_mat", e.evo_mat_cost), ledger(userId, "evo_mat", -e.evo_mat_cost, "evolve", m.id, now)];
      if (c.rare_food) st.push(...spend(userId, "food_rare", c.rare_food), ledger(userId, "food_rare", -c.rare_food, "evolve", m.id, now));
      st.push(db.prepare("INSERT INTO evolution_log (monster_id,stage,path,created_at) VALUES (?,?,?,?)").bind(m.id, to, path, now),
        db.prepare("UPDATE monsters SET stage = ?, path = ? WHERE id = ? AND owner_id = ? AND stage = ?").bind(to, path, m.id, userId, m.stage),
        db.prepare("INSERT OR IGNORE INTO evolution_collection (user_id,species_id,stage,path) VALUES (?,?,?,?)").bind(userId, m.species_id, to, path));
      return atomic(userId, key, { monsterId, stage: to, path, name: e.en }, st, now);
    },

    async ascend(userId, { monsterId, key }, now) {
      const m = await own(userId, monsterId); if (m.state !== "idle") throw new GameError("monster_busy"); if (m.stage < 3) throw new GameError("stage_too_low"); const star = m.stars + 1;
      if (star > 5) throw new GameError("max_stars"); if (m.level < levelCap(3, m.stars)) throw new GameError("level_too_low"); if (m.friendship < 50 + 10 * star) throw new GameError("friendship_too_low");
      const evo = 30 * star, gold = 1000 * star;
      return atomic(userId, key, { monsterId, stars: star, levelCap: levelCap(3, star) }, [...spend(userId, "evo_mat", evo), ledger(userId, "evo_mat", -evo, "ascend", m.id, now), ...spend(userId, "gold", gold), ledger(userId, "gold", -gold, "ascend", m.id, now),
        db.prepare("INSERT INTO ascend_log (monster_id,star,created_at) VALUES (?,?,?)").bind(m.id, star, now), db.prepare("UPDATE monsters SET stars = ? WHERE id = ? AND owner_id = ?").bind(star, m.id, userId)], now);
    },

    async startTraining(userId, { monsterId, element, key }, now) {
      const tc = await blevel(userId, "training_center"); if (!tc) throw new GameError("building_required"); if (element && !ELEMENTS.includes(element)) throw new GameError("invalid");
      const m = await own(userId, monsterId); if (m.state !== "idle") throw new GameError("monster_busy");
      const jid = uid(), ends = now + 3600, xp = Math.floor(40 * (1 + 0.2 * (tc - 1))), cap = Math.min(3, 1 + Math.floor((tc - 1) / 2)), gold = 100;
      return atomic(userId, key, { jobId: jid, endsAt: ends, xp }, [db.prepare("DELETE FROM monster_locks WHERE monster_id = ? AND expires_at < ?").bind(m.id, now), ...spend(userId, "gold", gold), ledger(userId, "gold", -gold, "training", jid, now),
        db.prepare("INSERT INTO monster_locks (monster_id,ref,expires_at) VALUES (?,?,?)").bind(m.id, jid, ends + 7 * 86400), db.prepare("UPDATE monsters SET state = 'training', state_ref = ? WHERE id = ? AND owner_id = ?").bind(jid, m.id, userId),
        db.prepare(`INSERT INTO training_jobs (id,user_id,monster_id,element,slot,ends_at,xp) VALUES (?2,?1,?3,?4,${SLOT("training_jobs", cap)},?5,?6)`).bind(userId, jid, m.id, element ?? null, ends, xp)], now);
    },

    async collectTraining(userId, { jobId, key }, now) {
      const j = await db.prepare("SELECT * FROM training_jobs WHERE id = ? AND user_id = ?").bind(jobId, userId).first(); if (!j) throw new GameError("not_found"); if (j.done) throw new GameError("conflict"); if (j.ends_at > now) throw new GameError("not_ready");
      const m = await own(userId, j.monster_id), day = Math.floor(now / 86400), used = (await db.prepare("SELECT xp FROM training_daily WHERE monster_id = ? AND day = ?").bind(m.id, day).first())?.xp ?? 0;
      const gain = Math.max(0, Math.min(j.xp, 300 - used)), n = addXp(m, Math.floor(gain * (m.personality === "curious" ? 1.1 : 1)));
      const st = [db.prepare("INSERT INTO claims (kind,id) VALUES ('training',?)").bind(jobId), db.prepare("UPDATE training_jobs SET done = 1 WHERE id = ?").bind(jobId), db.prepare("DELETE FROM monster_locks WHERE ref = ?").bind(jobId),
        db.prepare("UPDATE monsters SET state = 'idle', state_ref = NULL, level = ?, xp = ? WHERE id = ? AND owner_id = ?").bind(n.level, n.xp, m.id, userId)];
      if (gain) st.push(db.prepare("INSERT INTO training_daily (monster_id,day,xp) VALUES (?,?,?) ON CONFLICT(monster_id,day) DO UPDATE SET xp = xp + excluded.xp").bind(m.id, day, gain));
      if (j.element) st.push(db.prepare("INSERT INTO monster_affinity (monster_id,element,points) VALUES (?,?,1) ON CONFLICT(monster_id,element) DO UPDATE SET points = points + 1").bind(m.id, j.element));
      return atomic(userId, key, { monsterId: m.id, xpGained: gain, dailyCapReached: used + gain >= 300, level: n.level }, st, now);
    },
  };
}
