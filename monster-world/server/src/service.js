// MONSTER WORLD game service. Runs unchanged on Cloudflare D1 and on the local SQLite test shim.
// Rules: every mutation = ONE db.batch (atomic). First statement is an idempotency-key insert.
// CHECK / UNIQUE / PRIMARY KEY constraints abort the whole batch when a rule would be broken.
import { PERSONALITIES, happinessNow, mood, EGGS, rngFrom, randSeed, rollBp, pickSpecies, rollGenes, addXp, stats, satietyNow, FOOD_GAIN, makeUnit, newBattle, step, rewards, usable, HABITAT_CAP_H } from "./engine.js";
import { generatePhenotype } from "./phenotype.js";

export class GameError extends Error { constructor(code) { super(code); this.code = code; } }
const FOODS = ["fruit", "grain", "root", "spicy", "fungus", "rare"];
const RATE = `CASE s.rarity WHEN 'Common' THEN 20 WHEN 'Uncommon' THEN 28 WHEN 'Rare' THEN 40 WHEN 'Epic' THEN 60 WHEN 'Legendary' THEN 90 ELSE 130 END`;
const PEND = `(SELECT COALESCE(SUM(CAST(MIN(?1 - m.collect_ts, ${HABITAT_CAP_H*3600}) * ${RATE} * (1 + 0.05*(m.level-1)) * (1 + 0.2 * MAX(0, m.happiness - (?1 - m.happy_ts)/3600.0*2) / 100.0) / 3600.0 AS INTEGER)),0) FROM monsters m JOIN species s ON s.id = m.species_id WHERE m.owner_id = ?2 AND m.state = 'idle')`;
const uid = () => crypto.randomUUID();
const arenaSeason = now => {
  const d = new Date(now * 1000), year = d.getUTCFullYear(), month = d.getUTCMonth();
  const start = Date.UTC(year, month, 1) / 1000, end = Date.UTC(year, month + 1, 1) / 1000;
  return { key: year + "-" + String(month + 1).padStart(2, "0"), startsAt: start, endsAt: end, daysLeft: Math.max(0, Math.ceil((end - now) / 86400)) };
};
const OBJECTIVES = {
  daily: [
    {id:"hatch_1",event:"hatch",title:"فقس بيضة",titleEn:"Hatch an egg",target:1,reward:{gold:100}},
    {id:"feed_3",event:"feed",title:"أطعم وحوشك 3 مرات",titleEn:"Feed monsters 3 times",target:3,reward:{gold:75}},
    {id:"battle_1",event:"battle_win",title:"اكسب معركة",titleEn:"Win a battle",target:1,reward:{gold:150}},
  ],
  weekly: [
    {id:"hatch_5",event:"hatch",title:"فقس 5 بيضات",titleEn:"Hatch 5 eggs",target:5,reward:{gold:350}},
    {id:"feed_15",event:"feed",title:"أطعم وحوشك 15 مرة",titleEn:"Feed monsters 15 times",target:15,reward:{gold:300}},
    {id:"battle_5",event:"battle_win",title:"اكسب 5 معارك",titleEn:"Win 5 battles",target:5,reward:{gold:500}},
    {id:"arena_3",event:"arena_win",title:"اكسب 3 تحديات ساحة",titleEn:"Win 3 Arena battles",target:3,reward:{gold:700,arena_medal:2}},
  ],
  achievement: [
    {id:"first_hatch",event:"hatch",title:"أول تنين",titleEn:"First dragon",target:1,reward:{gold:250,gems:10}},
    {id:"hatch_10",event:"hatch",title:"جامع التنانين",titleEn:"Dragon collector",target:10,reward:{gold:500,gems:20}},
    {id:"feed_50",event:"feed",title:"مُربّي ماهر",titleEn:"Caring trainer",target:50,reward:{gold:500,gems:15}},
    {id:"battle_10",event:"battle_win",title:"محارب",titleEn:"Warrior",target:10,reward:{gold:750,gems:20}},
    {id:"arena_10",event:"arena_win",title:"بطل الساحة",titleEn:"Arena champion",target:10,reward:{gold:1000,arena_medal:5}},
  ],
};

const LOGIN_REWARDS = [
  { day: 1, gold: 100, gems: 0, evo_mat: 0 },
  { day: 2, gold: 150, gems: 0, evo_mat: 0 },
  { day: 3, gold: 200, gems: 0, evo_mat: 0 },
  { day: 4, gold: 0, gems: 5, evo_mat: 0 },
  { day: 5, gold: 300, gems: 0, evo_mat: 0 },
  { day: 6, gold: 0, gems: 0, evo_mat: 1 },
  { day: 7, gold: 500, gems: 2, evo_mat: 0 },
];
const utcDay = now => new Date(now * 1000).toISOString().slice(0, 10);

const objectivePeriods = now => {
  const d = new Date(now * 1000), day = d.toISOString().slice(0,10);
  const weekday = (d.getUTCDay() + 6) % 7, monday = new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()-weekday)).toISOString().slice(0,10);
  return { daily: day, weekly: monday };
};
const objectiveStatements = (db,userId,event,amount,now) => {
  const periods = objectivePeriods(now), stmts = [];
  for (const type of ["daily","weekly","achievement"]) {
    for (const o of OBJECTIVES[type].filter(x=>x.event===event)) {
      const period = type==="achievement" ? "all" : periods[type];
      stmts.push(db.prepare("INSERT INTO player_objectives (user_id,objective_type,period_key,objective_id,progress,target,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(user_id,objective_type,period_key,objective_id) DO UPDATE SET progress=MIN(player_objectives.target,player_objectives.progress+excluded.progress),updated_at=excluded.updated_at").bind(userId,type,period,o.id,amount,o.target,now));
    }
  }
  return stmts;
};


export async function atomicWith(db, userId, key, response, stmts, now) {
  if (!key) throw new GameError("idempotency_key_required");
  const idem = db.prepare("INSERT INTO idempotency_keys (key,user_id,response,expires_at) VALUES (?,?,?,?)").bind(key, userId, JSON.stringify(response), now + 86400);
  try { await db.batch([idem, ...stmts]); return response; }
  catch (e) {
    const m = String(e.message);
    if (m.includes("idempotency_keys")) { const r = await db.prepare("SELECT response FROM idempotency_keys WHERE user_id = ? AND key = ?").bind(userId, key).first(); return { ...JSON.parse(r.response), replayed: true }; }
    if (m.includes("eggs.slot") || m.includes("eggs.owner_id")) throw new GameError("hatchery_full");
    if (m.includes("construction_jobs.slot") || m.includes("construction_jobs.user_id, construction_jobs.slot")) throw new GameError("builders_busy");
    if (m.includes("construction_jobs.building") || m.includes("construction_jobs.user_id, construction_jobs.building")) throw new GameError("already_upgrading");
    if (m.includes("island_cells")) throw new GameError("cell_occupied");
    if (m.includes("farm_plots")) throw new GameError("plot_busy");
    if (m.includes("pet_log")) throw new GameError("already_played");
    if (m.includes("breed_guard")) throw new GameError("cooldown");
    if (m.includes("arena_season_claims")) throw new GameError("season_reward_claimed");
    if (m.includes("objective_claims")) throw new GameError("objective_already_claimed");
    if (m.includes("login_claims")) throw new GameError("login_already_claimed");
    if (m.includes("exploration_claims")) throw new GameError("expedition_claimed");
    if (m.includes("uq_exploration_active_user") || m.includes("exploration_runs.user_id")) throw new GameError("expedition_active");
    if (m.includes("evolution_log") || m.includes("ascend_log") || m.includes("claims")) throw new GameError("conflict");
    if (m.includes("training_jobs")) throw new GameError("training_slots_full");
    if (m.includes("construction_jobs.slot") && false) throw new GameError("x");
    if (m.includes("CHECK")) throw new GameError("insufficient_resources");
    if (m.includes("monster_locks")) throw new GameError("monster_locked");
    if (m.includes("hatch_log") || m.includes("battle_rewards") || m.includes("battle_turns")) throw new GameError("conflict");
    throw e;
  }
}

export function createGame(db, { species, abilities, crops = [], buildingLevels = [] }) {
  const bySp = Object.fromEntries(species.map(s => [s.id, s]));
  const ledger = (u, type, delta, reason, ref, now) => db.prepare("INSERT INTO ledger (user_id,type,delta,reason,ref_id,created_at) VALUES (?,?,?,?,?,?)").bind(u, type, delta, reason, ref ?? null, now);
  const spend = (u, type, n) => [db.prepare("INSERT OR IGNORE INTO resources (user_id,type,amount) VALUES (?,?,0)").bind(u, type), db.prepare("UPDATE resources SET amount = amount - ? WHERE user_id = ? AND type = ?").bind(n, u, type)]  // row guaranteed to exist, so the CHECK(amount >= 0) always fires on overspend (a missing row used to make the UPDATE a silent no-op);

  const atomic = (...a) => atomicWith(db, ...a);

  return {
    async seedData() {
      for (const c of crops) await db.prepare("INSERT OR REPLACE INTO crops (id,name_en,name_ar,food_type,seed_price,grow_s,yield,farm_level_req) VALUES (?,?,?,?,?,?,?,?)").bind(c.id, c.en, c.ar, c.food, c.seed, c.grow, c.yield, c.lvl).run();
      for (const b of buildingLevels) await db.prepare("INSERT OR REPLACE INTO building_levels (building,level,cost_gold,cost_mat,duration_s,island_level_req) VALUES (?,?,?,?,?,?)").bind(b.building, b.level, b.cost_gold, b.cost_mat ? JSON.stringify(b.cost_mat) : null, b.duration_s, b.island_level_req).run();
      await db.prepare("INSERT OR REPLACE INTO egg_types (id,name_en,name_ar,incubation_s,price_gold,price_gems,purchasable) VALUES ('bred','Bred Egg','Bred Egg',0,NULL,NULL,0)").run();
      for (const [id, e] of Object.entries(EGGS)) {
        await db.prepare("INSERT OR REPLACE INTO egg_types (id,name_en,name_ar,incubation_s,price_gold,price_gems,purchasable) VALUES (?,?,?,?,?,?,?)").bind(id, id, id, e.inc, e.gold || null, e.gems || null, id === "starter" ? 0 : 1).run();
        for (const [r, bp] of Object.entries(e.odds)) await db.prepare("INSERT OR REPLACE INTO egg_odds (egg_type,rarity,chance_bp) VALUES (?,?,?)").bind(id, r, bp).run();
      } for (const s of species) await db.prepare("INSERT OR REPLACE INTO species (id,name_en,name_ar,element,element2,is_hybrid,rarity,role,base_hp,base_atk,base_def,base_spd,fav_food,dis_food,habitat,breedable) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(s.id, s.en, s.ar ?? s.en, s.el, s.el2 ?? null, s.hybrid ? 1 : 0, s.r, s.role, ...s.s, s.fav, s.dis, s.hab, s.r === "Mythic" ? 0 : 1).run(); },

    async createUser({ telegramId, name, element = "Nature" }, now) {
      const ex = await db.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(telegramId).first(); if (ex) return { userId: ex.id, existing: true };
      if (!["Fire", "Water", "Nature"].includes(element)) throw new GameError("invalid_starter_element");
      const id = uid(), res = (t, a) => db.prepare("INSERT INTO resources (user_id,type,amount) VALUES (?,?,?)").bind(id, t, a);
      await db.batch([
        db.prepare("INSERT INTO users (id,telegram_id,display_name,energy_ts,created_at,last_seen_at) VALUES (?,?,?,?,?,?)").bind(id, telegramId, name, now, now, now),
        res("gold", 600), res("gems", 25), res("essence", 0), ...FOODS.slice(0, 5).map(f => res("food_" + f, 20)), res("food_rare", 0),
        db.prepare("INSERT INTO eggs (id,owner_id,egg_type,chosen_element,ready_at,slot,created_at) VALUES (?,?,?,?,?,1,?)").bind(uid(), id, "starter", element, now, now),
        ...[["farm", 0, 0], ["hatchery", 2, 0], ["habitat", 0, 2], ["warehouse", 2, 2]].flatMap(([b, x, y]) => { const pid = uid(); return [
          db.prepare("INSERT INTO buildings (user_id,building,level) VALUES (?,?,1)").bind(id, b),
          db.prepare("INSERT INTO placements (id,user_id,kind,ref,x,y,w,h) VALUES (?,?,'building',?,?,?,2,2)").bind(pid, id, b, x, y),
          ...[0, 1].flatMap(dx => [0, 1].map(dy => db.prepare("INSERT INTO island_cells (user_id,x,y,obj_id) VALUES (?,?,?,?)").bind(id, x + dx, y + dy, pid)))]; }),
      ]);
      return { userId: id, existing: false };
    },

    async objectiveBoard(userId, now) {
      const periods=objectivePeriods(now);
      const [daily,weekly,achievements,claims]=await Promise.all([
        db.prepare("SELECT objective_id,progress,target FROM player_objectives WHERE user_id=? AND objective_type='daily' AND period_key=?").bind(userId,periods.daily).all(),
        db.prepare("SELECT objective_id,progress,target FROM player_objectives WHERE user_id=? AND objective_type='weekly' AND period_key=?").bind(userId,periods.weekly).all(),
        db.prepare("SELECT objective_id,progress,target FROM player_objectives WHERE user_id=? AND objective_type='achievement' AND period_key='all'").bind(userId).all(),
        db.prepare("SELECT objective_type,period_key,objective_id FROM objective_claims WHERE user_id=?").bind(userId).all(),
      ]);
      const claimed=new Set(claims.results.map(x=>x.objective_type+"|"+x.period_key+"|"+x.objective_id));
      const shape=(type,rows,period)=>OBJECTIVES[type].map(o=>{const row=rows.find(x=>x.objective_id===o.id);return {...o,progress:row?.progress||0,claimed:claimed.has(type+"|"+period+"|"+o.id)};});
      return {periods,daily:shape("daily",daily.results,periods.daily),weekly:shape("weekly",weekly.results,periods.weekly),achievements:shape("achievement",achievements.results,"all")};
    },
    async claimObjective(userId,{type,id,key},now) {
      if(!["daily","weekly","achievement"].includes(type))throw new GameError("invalid_objective");
      const def=OBJECTIVES[type].find(x=>x.id===id);if(!def)throw new GameError("invalid_objective");
      const period=type==="achievement"?"all":objectivePeriods(now)[type];
      const row=await db.prepare("SELECT progress FROM player_objectives WHERE user_id=? AND objective_type=? AND period_key=? AND objective_id=?").bind(userId,type,period,id).first();
      if(!row||row.progress<def.target)throw new GameError("objective_not_complete");
      const ref=uid(),reward=def.reward;
      const stmts=[db.prepare("INSERT INTO objective_claims (user_id,objective_type,period_key,objective_id,claimed_at) VALUES (?,?,?,?,?)").bind(userId,type,period,id,now)];
      for(const [resource,amount] of Object.entries(reward)){
        stmts.push(db.prepare("INSERT INTO resources (user_id,type,amount) VALUES (?,?,?) ON CONFLICT(user_id,type) DO UPDATE SET amount=amount+excluded.amount").bind(userId,resource,amount));
        stmts.push(ledger(userId,resource,amount,"objective_reward",ref,now));
      }
      return atomic(userId,key,{type,id,period,reward},stmts,now);
    },


    async loginStatus(userId, now) {
      const day = utcDay(now), yesterday = utcDay(now - 86400);
      const [streak, claim] = await Promise.all([
        db.prepare("SELECT last_claim_day,current_streak,best_streak,total_claims FROM login_streak WHERE user_id=?").bind(userId).first(),
        db.prepare("SELECT streak_day,gold_reward,gems_reward,evo_mat_reward FROM login_claims WHERE user_id=? AND claim_day=?").bind(userId,day).first(),
      ]);
      const last = streak?.last_claim_day || null, claimedToday = !!claim;
      const active = last === day || last === yesterday;
      const currentStreak = active ? (streak?.current_streak || 0) : 0;
      const nextStreakDay = claimedToday ? claim.streak_day : (last === yesterday ? (streak?.current_streak || 0) + 1 : 1);
      const reward = LOGIN_REWARDS[(nextStreakDay - 1) % LOGIN_REWARDS.length];
      return { day, lastClaimDay:last, currentStreak, bestStreak:streak?.best_streak || 0,
        totalClaims:streak?.total_claims || 0, claimedToday, nextStreakDay,
        reward:{gold:reward.gold,gems:reward.gems,evo_mat:reward.evo_mat}, cycle:LOGIN_REWARDS };
    },
    async claimLogin(userId, { key }, now) {
      const day = utcDay(now), ref = "daily_login:" + userId + ":" + day;
      const statements = [
        db.prepare("INSERT INTO login_claims (user_id,claim_day,streak_day,gold_reward,gems_reward,evo_mat_reward,claimed_at) SELECT ?,?,v.streak_day,CASE ((v.streak_day-1)%7)+1 WHEN 1 THEN 100 WHEN 2 THEN 150 WHEN 3 THEN 200 WHEN 5 THEN 300 WHEN 7 THEN 500 ELSE 0 END,CASE ((v.streak_day-1)%7)+1 WHEN 4 THEN 5 WHEN 7 THEN 2 ELSE 0 END,CASE ((v.streak_day-1)%7)+1 WHEN 6 THEN 1 ELSE 0 END,? FROM (SELECT CASE WHEN s.last_claim_day=date(?, '-1 day') THEN s.current_streak+1 ELSE 1 END AS streak_day FROM (SELECT 1) seed LEFT JOIN login_streak s ON s.user_id=?) v").bind(userId,day,now,day,userId),
        db.prepare("INSERT INTO login_streak (user_id,last_claim_day,current_streak,best_streak,total_claims,updated_at) SELECT user_id,claim_day,streak_day,streak_day,1,claimed_at FROM login_claims WHERE user_id=? AND claim_day=? ON CONFLICT(user_id) DO UPDATE SET last_claim_day=excluded.last_claim_day,current_streak=excluded.current_streak,best_streak=MAX(login_streak.best_streak,excluded.current_streak),total_claims=login_streak.total_claims+1,updated_at=excluded.updated_at").bind(userId,day),
        db.prepare("INSERT INTO resources (user_id,type,amount) SELECT user_id,'gold',gold_reward FROM login_claims WHERE user_id=? AND claim_day=? AND gold_reward>0 ON CONFLICT(user_id,type) DO UPDATE SET amount=amount+excluded.amount").bind(userId,day),
        db.prepare("INSERT INTO resources (user_id,type,amount) SELECT user_id,'gems',gems_reward FROM login_claims WHERE user_id=? AND claim_day=? AND gems_reward>0 ON CONFLICT(user_id,type) DO UPDATE SET amount=amount+excluded.amount").bind(userId,day),
        db.prepare("INSERT INTO resources (user_id,type,amount) SELECT user_id,'evo_mat',evo_mat_reward FROM login_claims WHERE user_id=? AND claim_day=? AND evo_mat_reward>0 ON CONFLICT(user_id,type) DO UPDATE SET amount=amount+excluded.amount").bind(userId,day),
        db.prepare("INSERT INTO ledger (user_id,type,delta,reason,ref_id,created_at) SELECT user_id,'gold',gold_reward,'daily_login',?,claimed_at FROM login_claims WHERE user_id=? AND claim_day=? AND gold_reward>0").bind(ref,userId,day),
        db.prepare("INSERT INTO ledger (user_id,type,delta,reason,ref_id,created_at) SELECT user_id,'gems',gems_reward,'daily_login',?,claimed_at FROM login_claims WHERE user_id=? AND claim_day=? AND gems_reward>0").bind(ref,userId,day),
        db.prepare("INSERT INTO ledger (user_id,type,delta,reason,ref_id,created_at) SELECT user_id,'evo_mat',evo_mat_reward,'daily_login',?,claimed_at FROM login_claims WHERE user_id=? AND claim_day=? AND evo_mat_reward>0").bind(ref,userId,day),
      ];
      const result = await atomic(userId,key,{claimDay:day},statements,now);
      const claimDay = result.claimDay || day;
      const claim = await db.prepare("SELECT claim_day,streak_day,gold_reward,gems_reward,evo_mat_reward,claimed_at FROM login_claims WHERE user_id=? AND claim_day=?").bind(userId,claimDay).first();
      return { claimDay:claim.claim_day, streakDay:claim.streak_day,
        reward:{gold:claim.gold_reward,gems:claim.gems_reward,evo_mat:claim.evo_mat_reward},
        claimedAt:claim.claimed_at, replayed:!!result.replayed };
    },

    async state(userId, now) {
      const [r, m, e, u] = await Promise.all([
        db.prepare("SELECT type, amount FROM resources WHERE user_id = ?").bind(userId).all(),
        db.prepare("SELECT id,species_id,level,xp,stage,stars,satiety,satiety_ts,state,condition,personality,happiness,happy_ts,friendship,breed_count,breed_ready_at,phenotype_json,parent_a,parent_b,generation FROM monsters WHERE owner_id = ? ORDER BY created_at").bind(userId).all(),
        db.prepare("SELECT id,egg_type,ready_at,hatched FROM eggs WHERE owner_id = ? AND hatched = 0").bind(userId).all(),
        db.prepare("SELECT wild_energy, energy_ts FROM users WHERE id = ?").bind(userId).first()]);
      const energy = Math.min(30, u.wild_energy + Math.floor((now - u.energy_ts) / 1800) * 5);
      return { now, resources: Object.fromEntries(r.results.map(x => [x.type, x.amount])), wildEnergy: energy, eggs: e.results,
        monsters: m.results.map(x => ({ ...x, mood: mood(x, now), happiness: Math.round(happinessNow(x, now)), satiety: Math.round(satietyNow(x, now)), stats: stats(bySp[x.species_id], { ...x, gene_vigor: 15, gene_might: 15, gene_guard: 15, gene_swift: 15 }) })) };
    },

    async buyEgg(userId, { type, element, key }, now) {
      const eg = EGGS[type]; if (!eg || type === "starter") throw new GameError("invalid_egg");
      const id = uid(), res = { eggId: id, readyAt: now + eg.inc };
      const st = [];
      if (eg.gold) st.push(...spend(userId, "gold", eg.gold), ledger(userId, "gold", -eg.gold, "egg_" + type, id, now));
      if (eg.gems) st.push(...spend(userId, "gems", eg.gems), ledger(userId, "gems", -eg.gems, "egg_" + type, id, now));
      st.push(db.prepare("INSERT INTO eggs (id,owner_id,egg_type,chosen_element,ready_at,slot,created_at) VALUES (?2,?1,?3,?4,?5,(SELECT MIN(n) FROM (SELECT 1 n UNION SELECT 2) WHERE n NOT IN (SELECT slot FROM eggs WHERE owner_id = ?1 AND hatched = 0)),?6)").bind(userId, id, type, element ?? null, res.readyAt, now));
      return atomic(userId, key, res, st, now);
    },

    async hatch(userId, { eggId, key }, now) {
      const egg = await db.prepare("SELECT * FROM eggs WHERE id = ? AND owner_id = ?").bind(eggId, userId).first();
      if (!egg) throw new GameError("not_found"); if (egg.hatched) throw new GameError("conflict"); if (egg.ready_at > now) throw new GameError("not_ready");
      let seed = randSeed(), rng = rngFrom(seed), roll = 0, sp, g, pers, hue, shiny, phenotype;
      if (egg.egg_type === "bred") { const sl = JSON.parse(egg.sealed); seed = sl.seed; sp = bySp[sl.species]; g = sl.genes; pers = sl.personality; hue = sl.hue; shiny = sl.shiny; phenotype = sl.phenotype || null; }   // outcome was rolled and sealed at breeding time
      else { const [rarity, r0] = rollBp(EGGS[egg.egg_type].odds, rng); roll = r0; sp = pickSpecies(species, rarity, egg.chosen_element, rng); g = rollGenes(rng); pers = PERSONALITIES[Math.floor(rng() * PERSONALITIES.length)]; hue = Math.floor(rng() * 61) - 30; shiny = rng() < 0.005 ? 1 : 0; }
      phenotype ||= generatePhenotype(seed + ":hatch-phenotype", g, sp.el, sp.el2);
      const parentA=egg.parent_a&&egg.parent_b?egg.parent_a:null,parentB=egg.parent_a&&egg.parent_b?egg.parent_b:null;
      let generation=0;
      if(parentA&&parentB){
        const parentRows=await db.prepare("SELECT id,generation FROM monsters WHERE owner_id=? AND id IN (?,?)").bind(userId,parentA,parentB).all();
        generation=Math.max(0,...parentRows.results.map(row=>Number(row.generation)||0))+1;
      }
      const mid = uid();
      const had = await db.prepare("SELECT 1 x FROM monsters WHERE owner_id = ? AND species_id = ?").bind(userId, sp.id).first();
      const lineage={generation,parentA,parentB,isHybrid:!!sp.hybrid};
      const res = { monsterId: mid, species: sp.id, rarity: sp.r, personality: pers, hue, shiny: !!shiny, phenotype, lineage, newSpecies: !had };
      return atomic(userId, key, res, [
        db.prepare("INSERT INTO hatch_log (egg_id,owner_id,egg_type,seed,roll,rarity,species_id,monster_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(eggId, userId, egg.egg_type, seed, roll, sp.r, sp.id, mid, now),
        db.prepare("UPDATE eggs SET hatched = 1 WHERE id = ? AND owner_id = ?").bind(eggId, userId),
        db.prepare("INSERT INTO monsters (id,owner_id,species_id,gene_vigor,gene_might,gene_guard,gene_swift,satiety_ts,origin,created_at,collect_ts,personality,hue,shiny,phenotype_json,parent_a,parent_b,generation) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(mid, userId, sp.id, g.vigor, g.might, g.guard, g.swift, now, egg.egg_type, now, now, pers, hue, shiny, JSON.stringify(phenotype), parentA, parentB, generation),
        ...objectiveStatements(db,userId,"hatch",1,now),
      ], now);
    },

    async pendingIncome(userId, now) { return (await db.prepare(`SELECT ${PEND} AS p`).bind(now, userId).first()).p; },
    async collectIncome(userId, { key }, now) { // payout is computed INSIDE the batch from stored timestamps: retries and races cannot double-pay
      const preview = await this.pendingIncome(userId, now);
      return atomic(userId, key, { gold: preview }, [
        db.prepare(`INSERT INTO ledger (user_id,type,delta,reason,ref_id,created_at) SELECT ?3,'gold',${PEND},'habitat',NULL,?1 WHERE ${PEND} > 0`).bind(now, userId, userId),
        db.prepare(`UPDATE resources SET amount = amount + ${PEND} WHERE user_id = ?2 AND type = 'gold'`).bind(now, userId),
        db.prepare("UPDATE monsters SET collect_ts = ? WHERE owner_id = ? AND state = 'idle'").bind(now, userId),
      ], now);
    },

    async feed(userId, { monsterId, food, key }, now) {
      const m = await db.prepare("SELECT id,species_id,personality FROM monsters WHERE id = ? AND owner_id = ?").bind(monsterId, userId).first(); if (!m) throw new GameError("not_found");
      const sp = bySp[m.species_id], f = (food ?? sp.fav).toLowerCase(); if (!FOODS.includes(f)) throw new GameError("invalid_food");
      const gain = sp.fav.toLowerCase() === f ? FOOD_GAIN.fav * (m.personality === "greedy" ? 1.2 : 1) : sp.dis.toLowerCase() === f ? FOOD_GAIN.dis : FOOD_GAIN.neutral;
      return atomic(userId, key, { monsterId, food: f, satietyGain: gain }, [
        ...spend(userId, "food_" + f, 1), ledger(userId, "food_" + f, -1, "feed", monsterId, now),
        db.prepare("UPDATE monsters SET satiety = MIN(100, MAX(0, satiety - (?1 - satiety_ts)/3600.0 * (CASE personality WHEN 'lazy' THEN 0.75 ELSE 1 END)) + ?2), satiety_ts = ?1 WHERE id = ?3 AND owner_id = ?4").bind(now, gain, monsterId, userId),
        ...objectiveStatements(db,userId,"feed",1,now),
      ], now);
    },

    async startBattle(userId, { team, mode = "wild", key }, now) {
      if (!["wild", "arena", "arena_3v3"].includes(mode)) throw new GameError("invalid_mode");
      if (!Array.isArray(team) || team.length < 1 || team.length > 3 || new Set(team).size !== team.length) throw new GameError("invalid_team");
      if (mode === "arena_3v3" && team.length !== 3) throw new GameError("full_team_required");
      if (mode !== "wild" && !(await db.prepare("SELECT level FROM buildings WHERE user_id=? AND building='arena'").bind(userId).first())) throw new GameError("building_required");
      const rows = [];
      for (const id of team) { const m = await db.prepare("SELECT * FROM monsters WHERE id = ? AND owner_id = ?").bind(id, userId).first(); if (!m) throw new GameError("not_found"); rows.push(m); }
      const bid = uid(), seed = randSeed(), rng = rngFrom(seed);
      const avg = Math.max(1, Math.round(rows.reduce((s, m) => s + m.level, 0) / rows.length)) + (mode === "arena" ? 2 : 0);
      const pool = species.filter(s => s.hab === "Sunpetal Isle" && ["Common", "Uncommon", "Rare"].includes(s.r));
      const enemyCount = mode === "arena_3v3" ? 3 : Math.max(1, team.length - 1);
      const enemies = Array.from({ length: enemyCount }, () => { const sp = pool[Math.floor(rng() * pool.length)]; return makeUnit(sp, { id: "wild_" + uid(), level: avg, stage: 1, gene_vigor: 15, gene_might: 15, gene_guard: 15, gene_swift: 15 }, abilities); });
      const state = newBattle(seed, rows.map(m => makeUnit(bySp[m.species_id], m, abilities)), enemies); state.mode = mode;
      const st = [db.prepare("DELETE FROM monster_locks WHERE expires_at < ?").bind(now)];
      if (mode !== "wild") st.push(...spend(userId, "gold", 50), ledger(userId, "gold", -50, "arena_entry", bid, now));
      for (const m of rows) st.push(db.prepare("INSERT INTO monster_locks (monster_id,ref,expires_at) VALUES (?,?,?)").bind(m.id, bid, now + 900));
      st.push(db.prepare("UPDATE monsters SET state = 'battle', state_ref = ? WHERE owner_id = ? AND id IN (" + team.map(() => "?").join(",") + ")").bind(bid, userId, ...team));
      if (mode === "wild") st.push(db.prepare("UPDATE users SET wild_energy = MIN(30, wild_energy + ((?1 - energy_ts)/1800)*5) - 1, energy_ts = CASE WHEN wild_energy + ((?1 - energy_ts)/1800)*5 >= 30 THEN ?1 ELSE energy_ts + ((?1 - energy_ts)/1800)*1800 END WHERE id = ?2").bind(now, userId));
      st.push(db.prepare("INSERT INTO battles (id,mode,attacker_id,defender_ref,seed,state,expires_at,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(bid, mode === "wild" ? "wild" : "pvp", userId, mode === "wild" ? "sunpetal" : "island_arena", seed, JSON.stringify(state), now + 900, now));
      return atomic(userId, key, { battleId: bid, ...view(state) }, st, now);
    },

    async battleHistory(userId, limit = 15) {
      const rows = await db.prepare("SELECT id,mode,status,state,turn,created_at FROM battles WHERE attacker_id=? ORDER BY created_at DESC LIMIT ?").bind(userId,Math.max(1,Math.min(30,limit))).all();
      return { battles: rows.results.map(row => {
        let state = {}; try { state = JSON.parse(row.state); } catch {}
        return { id:row.id,mode:state.mode||row.mode,status:row.status,turn:row.turn,createdAt:row.created_at,winner:state.winner||null,
          player:(state.player||[]).map(u=>({name:u.name,el:u.el,el2:u.el2||null})),enemy:(state.enemy||[]).map(u=>({name:u.name,el:u.el,el2:u.el2||null})),synergy:state.synergy||null };
      }) };
    },

    async arenaLeaderboard(userId, now = Math.floor(Date.now() / 1000)) {
      const season = arenaSeason(now);
      const previous = arenaSeason(season.startsAt - 1);
      const [top, mine, mineSeason, previousScore, previousClaim] = await Promise.all([
        db.prepare("SELECT u.display_name AS name, r.amount AS medals FROM resources r JOIN users u ON u.id=r.user_id WHERE r.type='arena_medal' AND r.amount>0 AND u.status='active' ORDER BY r.amount DESC, u.created_at ASC LIMIT 20").all(),
        db.prepare("SELECT COALESCE((SELECT amount FROM resources WHERE user_id=? AND type='arena_medal'),0) AS medals").bind(userId).first(),
        db.prepare("SELECT points FROM arena_season_scores WHERE season_key=? AND user_id=?").bind(season.key, userId).first(),
        db.prepare("SELECT points FROM arena_season_scores WHERE season_key=? AND user_id=?").bind(previous.key, userId).first(),
        db.prepare("SELECT 1 AS claimed FROM arena_season_claims WHERE season_key=? AND user_id=?").bind(previous.key, userId).first(),
      ]);
      const [ahead, seasonTop, seasonAhead, previousAhead] = await Promise.all([
        db.prepare("SELECT COUNT(*) AS n FROM resources r JOIN users u ON u.id=r.user_id WHERE r.type='arena_medal' AND r.amount>? AND u.status='active'").bind(mine.medals).first(),
        db.prepare("SELECT u.display_name AS name, s.points FROM arena_season_scores s JOIN users u ON u.id=s.user_id WHERE s.season_key=? AND s.points>0 AND u.status='active' ORDER BY s.points DESC, u.created_at ASC LIMIT 20").bind(season.key).all(),
        db.prepare("SELECT COUNT(*) AS n FROM arena_season_scores s JOIN users u ON u.id=s.user_id WHERE s.season_key=? AND s.points>? AND u.status='active'").bind(season.key, mineSeason?.points || 0).first(),
        previousScore ? db.prepare("SELECT COUNT(*) AS n FROM arena_season_scores s JOIN users u ON u.id=s.user_id JOIN users me ON me.id=? WHERE s.season_key=? AND (s.points>? OR (s.points=? AND (u.created_at<me.created_at OR (u.created_at=me.created_at AND s.user_id<me.id))) ) AND u.status='active'").bind(userId, previous.key, previousScore.points, previousScore.points).first() : Promise.resolve({n:0}),
      ]);
      const previousRank = previousScore ? previousAhead.n + 1 : null;
      const prize = previousRank===1?{gold:3000,medals:10}:previousRank===2?{gold:1500,medals:6}:previousRank===3?{gold:750,medals:3}:null;
      return { season, previousReward: previousScore ? { seasonKey: previous.key, points: previousScore.points, rank: previousRank, claimed: !!previousClaim, prize } : null, top: top.results, seasonTop: seasonTop.results, me: { medals: mine.medals, rank: ahead.n + 1, seasonPoints: mineSeason?.points || 0, seasonRank: seasonAhead.n + 1 } };
    },

    async claimArenaSeasonReward(userId, { key }, now) {
      const current = arenaSeason(now), previous = arenaSeason(current.startsAt - 1);
      const score = await db.prepare("SELECT points FROM arena_season_scores WHERE season_key=? AND user_id=?").bind(previous.key,userId).first();
      if (!score || score.points <= 0) throw new GameError("no_season_reward");
      const ahead = await db.prepare("SELECT COUNT(*) AS n FROM arena_season_scores s JOIN users u ON u.id=s.user_id JOIN users me ON me.id=? WHERE s.season_key=? AND (s.points>? OR (s.points=? AND (u.created_at<me.created_at OR (u.created_at=me.created_at AND s.user_id<me.id))) ) AND u.status='active'").bind(userId,previous.key,score.points,score.points).first();
      const rank = ahead.n + 1;
      const prize = rank===1?{gold:3000,medals:10}:rank===2?{gold:1500,medals:6}:rank===3?{gold:750,medals:3}:null;
      if (!prize) throw new GameError("no_season_reward");
      const ref = uid();
      const credit = (type,amount) => db.prepare("INSERT INTO resources (user_id,type,amount) VALUES (?,?,?) ON CONFLICT(user_id,type) DO UPDATE SET amount=amount+excluded.amount").bind(userId,type,amount);
      return atomic(userId,key,{seasonKey:previous.key,rank,...prize},[
        db.prepare("INSERT INTO arena_season_claims (season_key,user_id,rank,claimed_at) VALUES (?,?,?,?)").bind(previous.key,userId,rank,now),
        credit("gold",prize.gold),credit("arena_medal",prize.medals),
        ledger(userId,"gold",prize.gold,"arena_season_reward",ref,now),
        ledger(userId,"arena_medal",prize.medals,"arena_season_reward",ref,now),
      ],now);
    },

    async buyArenaReward(userId, { reward, key }, now) {
      const offers = {
        evo_mat: { cost: 5, amount: 1 },
        essence: { cost: 4, amount: 3 },
        gold: { cost: 3, amount: 500 },
      };
      const offer = offers[reward];
      if (!offer) throw new GameError("invalid_reward");
      const ref = uid();
      const stmts = [
        ...spend(userId, "arena_medal", offer.cost),
        db.prepare("INSERT INTO resources (user_id,type,amount) VALUES (?,?,?) ON CONFLICT(user_id,type) DO UPDATE SET amount=amount+excluded.amount").bind(userId, reward, offer.amount),
        ledger(userId, "arena_medal", -offer.cost, "arena_shop", ref, now),
        ledger(userId, reward, offer.amount, "arena_shop", ref, now),
      ];
      return atomic(userId, key, { reward, amount: offer.amount, medalsSpent: offer.cost }, stmts, now);
    },

    async battleAct(userId, { battleId, action = "attack", key }, now) {
      const b = await db.prepare("SELECT * FROM battles WHERE id = ? AND attacker_id = ?").bind(battleId, userId).first();
      if (!b) throw new GameError("not_found"); if (b.status !== "active") throw new GameError("battle_over"); if (b.expires_at < now) throw new GameError("battle_expired");
      const s = JSON.parse(b.state), battleMode = s.mode || b.mode, ids = s.player.map(u => u.id); let log = [];
      if (action === "surrender") { s.over = true; s.winner = "enemy"; s.turn++; } else { try { log = step(s, action); } catch (e) { throw new GameError(e.message); } }
      const turnNo = s.turn, st = [db.prepare("INSERT INTO battle_turns (battle_id,n,actor,action,result) VALUES (?,?,?,?,?)").bind(battleId, turnNo, "p", action, JSON.stringify(log))];
      let rw = null;
      if (!s.over) st.push(db.prepare("UPDATE battles SET state = ?, turn = ? WHERE id = ?").bind(JSON.stringify(s), s.turn, battleId));
      else {
        const win = s.winner === "player"; rw = win ? { ...rewards(s.enemy[0].level), ...(battleMode !== "wild" ? { gold: rewards(s.enemy[0].level).gold + 50, xp: rewards(s.enemy[0].level).xp + 20, arena_medal: battleMode === "arena_3v3" ? 2 : 1 } : {}), evo_mat: 1, essence: rngFrom(s.seed + ":drop")() < 0.25 ? 1 : 0 } : { gold: 0, xp: 0 };
        st.push(db.prepare("INSERT INTO battle_rewards (battle_id) VALUES (?)").bind(battleId),
          db.prepare("UPDATE battles SET state = ?, turn = ?, status = ?, rewarded = 1 WHERE id = ?").bind(JSON.stringify(s), s.turn, win ? "won" : "lost", battleId),
          db.prepare("DELETE FROM monster_locks WHERE ref = ?").bind(battleId));
        if (rw.gold) st.push(db.prepare("UPDATE resources SET amount = amount + ? WHERE user_id = ? AND type = 'gold'").bind(rw.gold, userId), ledger(userId, "gold", rw.gold, "battle_win", battleId, now));
        if (win && battleMode !== "wild") {
          const season = arenaSeason(now), points = battleMode === "arena_3v3" ? 2 : 1;
          st.push(db.prepare("INSERT INTO arena_season_scores (season_key,user_id,points,updated_at) VALUES (?,?,?,?) ON CONFLICT(season_key,user_id) DO UPDATE SET points=points+excluded.points,updated_at=excluded.updated_at").bind(season.key, userId, points, now));
        }
        if (win) st.push(...objectiveStatements(db,userId,"battle_win",1,now),...(battleMode!=="wild"?objectiveStatements(db,userId,"arena_win",1,now):[]));
        const credit = (t, n) => db.prepare("INSERT INTO resources (user_id,type,amount) VALUES (?,?,?) ON CONFLICT(user_id,type) DO UPDATE SET amount = amount + excluded.amount").bind(userId, t, n);
        for (const t of ["evo_mat", "essence", "arena_medal"]) if (rw[t]) st.push(credit(t, rw[t]), ledger(userId, t, rw[t], battleMode !== "wild" ? "arena_win" : "battle_win", battleId, now));
        for (const u of s.player) {
          const m = await db.prepare("SELECT level,xp,stage,stars,personality FROM monsters WHERE id = ?").bind(u.id).first();
          const n = win && u.hp > 0 ? addXp(m, Math.floor(rw.xp * (m.personality === "curious" ? 1.1 : 1))) : m; u.gained = n.level - m.level;
          st.push(db.prepare("UPDATE monsters SET level = ?, xp = ?, state = 'idle', state_ref = NULL WHERE id = ? AND owner_id = ?").bind(n.level, n.xp, u.id, userId));
        }
      }
      return atomic(userId, key, { battleId, log, rewards: rw, ...view(s) }, st, now);
    },
  };
}
export const view = s => ({ over: s.over, winner: s.winner, turn: s.turn, player: s.player.map(u => ({ name: u.name, hp: u.hp, maxhp: u.maxhp, level: u.level, el: u.el, el2: u.el2 || null, abilities: usable(u).map(a => a.id), statuses: [...Object.entries(u.statuses || {}).filter(([k,v]) => v > 0 && k !== "regenPct").map(([k]) => k), ...(u.burn > 0 ? ["burn"] : [])], shield: u.shield || 0 })),
  enemy: s.enemy.map(u => ({ name: u.name, hp: u.hp, maxhp: u.maxhp, level: u.level, el: u.el, el2: u.el2 || null, statuses: [...Object.entries(u.statuses || {}).filter(([k,v]) => v > 0 && k !== "regenPct").map(([k]) => k), ...(u.burn > 0 ? ["burn"] : [])], shield: u.shield || 0 })), active: { player: s.pi, enemy: s.ei }, synergy: s.synergy || null });
