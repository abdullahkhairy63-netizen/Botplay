// Island systems: farm, construction timers, free placement with collision, decorations, monster play. All writes = one atomic batch.
import { GameError, atomicWith } from "./service.js";
import { happinessNow } from "./engine.js";

const uid = () => crypto.randomUUID();
const MARKET_OFFERS = { fruit:50, grain:75, root:120, spicy:160, fungus:220, rare:300 };
const MARKET_PACK_SIZE = 5;
export const islandLevel = xp => 1 + Math.floor(Math.sqrt(xp / 50));
export const plotCount = lvl => Math.min(36, 6 + 3 * (lvl - 1));
export const storageCap = lvl => Math.floor(100 * Math.pow(1.3, lvl - 1));
export const gridSize = il => 10 + 2 * Math.floor(il / 3);
const BUILDER_SLOT = "(SELECT MIN(n) FROM (SELECT 1 n UNION SELECT 2) WHERE n NOT IN (SELECT slot FROM construction_jobs WHERE user_id = ?1 AND done = 0))";

export function createIsland(db, { decorations = [], unlocks = {} }) {
  const dec = Object.fromEntries(decorations.map(d => [d.id, d]));
  const atomic = (...a) => atomicWith(db, ...a);
  const ledger = (u, type, delta, reason, ref, now) => db.prepare("INSERT INTO ledger (user_id,type,delta,reason,ref_id,created_at) VALUES (?,?,?,?,?,?)").bind(u, type, delta, reason, ref ?? null, now);
  const spend = (u, type, n) => [db.prepare("INSERT OR IGNORE INTO resources (user_id,type,amount) VALUES (?,?,0)").bind(u, type), db.prepare("UPDATE resources SET amount = amount - ? WHERE user_id = ? AND type = ?").bind(n, u, type)]  // row guaranteed to exist, so the CHECK(amount >= 0) always fires on overspend (a missing row used to make the UPDATE a silent no-op);
  const lvls = async u => Object.fromEntries((await db.prepare("SELECT building, level FROM buildings WHERE user_id = ?").bind(u).all()).results.map(r => [r.building, r.level]));
  const ilevel = async u => islandLevel((await db.prepare("SELECT xp FROM users WHERE id = ?").bind(u).first()).xp);
  const mineInfo = async (userId, now) => {
    const row = await db.prepare("SELECT b.level, COALESCE((SELECT MAX(ends_at) FROM construction_jobs WHERE user_id=? AND building='mine' AND to_level=1 AND done=1),0) built_at, COALESCE((SELECT MAX(created_at) FROM ledger WHERE user_id=? AND reason='mine_collect'),0) last_claim FROM buildings b WHERE b.user_id=? AND b.building='mine'").bind(userId,userId,userId).first();
    if (!row) return { level:0, ratePerHour:0, pendingGold:0, capHours:8 };
    const ratePerHour = 10 + 5 * (row.level - 1);
    const elapsed = Math.max(0, Math.min(8 * 3600, now - Math.max(row.built_at,row.last_claim)));
    return { level:row.level, ratePerHour, pendingGold:Math.floor(elapsed * ratePerHour / 3600), capHours:8 };
  };
  const MINE_PENDING = "CAST(MIN(MAX(0, ?1 - MAX(COALESCE((SELECT MAX(created_at) FROM ledger WHERE user_id=?2 AND reason='mine_collect'),0), COALESCE((SELECT MAX(ends_at) FROM construction_jobs WHERE user_id=?2 AND building='mine' AND to_level=1 AND done=1),0))),28800) * (10 + 5 * (COALESCE((SELECT level FROM buildings WHERE user_id=?2 AND building='mine'),1)-1)) / 3600 AS INTEGER)";

  const api = {
    // Applies finished constructions exactly once (guards inside the batch make a double settle a no-op).
    async settle(userId, now) {
      const due = (await db.prepare("SELECT id,building,to_level FROM construction_jobs WHERE user_id = ? AND done = 0 AND ends_at <= ?").bind(userId, now).all()).results;
      for (const j of due) {
        const live = "EXISTS (SELECT 1 FROM construction_jobs WHERE id = ?1 AND done = 0)";
        await db.batch([
          j.to_level === 1 ? db.prepare(`INSERT INTO buildings (user_id,building,level) SELECT ?2, ?3, 1 WHERE ${live}`).bind(j.id, userId, j.building)
            : db.prepare(`UPDATE buildings SET level = ?4 WHERE user_id = ?2 AND building = ?3 AND level = ?4 - 1 AND ${live}`).bind(j.id, userId, j.building, j.to_level),
          db.prepare(`UPDATE users SET xp = xp + ?3 WHERE id = ?2 AND ${live}`).bind(j.id, userId, 40 * j.to_level),
          db.prepare("UPDATE construction_jobs SET done = 1 WHERE id = ? AND done = 0").bind(j.id)]);
      }
      return due.length;
    },

    async view(userId, now) {
      await this.settle(userId, now);
      const [u, b, j, p, pl] = await Promise.all([
        db.prepare("SELECT xp FROM users WHERE id = ?").bind(userId).first(),
        db.prepare("SELECT building, level FROM buildings WHERE user_id = ?").bind(userId).all(),
        db.prepare("SELECT building,to_level,ends_at FROM construction_jobs WHERE user_id = ? AND done = 0").bind(userId).all(),
        db.prepare("SELECT p.slot,p.crop_id,p.ready_at FROM farm_plots p WHERE p.user_id = ?").bind(userId).all(),
        db.prepare("SELECT id,kind,ref,x,y,w,h,rot FROM placements WHERE user_id = ?").bind(userId).all()]);
      const il = islandLevel(u.xp), lv = Object.fromEntries(b.results.map(r => [r.building, r.level]));
      return { islandLevel: il, islandXp: u.xp, grid: gridSize(il), buildings: lv, constructions: j.results, plots: p.results, plotCount: plotCount(lv.farm ?? 1), storageCap: storageCap(lv.warehouse ?? 1), placements: pl.results, mine: await mineInfo(userId, now), laboratory: { level:lv.laboratory||0, essenceCost:5, evoMatOutput:lv.laboratory?Math.min(5,1+Math.floor((lv.laboratory-1)/2)):0 }, market: { level:lv.market||0, packSize:MARKET_PACK_SIZE, offers:MARKET_OFFERS } };
    },

    async upgrade(userId, { building, key }, now) {
      await this.settle(userId, now);
      const lv = (await lvls(userId))[building]; if (!lv) throw new GameError("not_found");
      const row = await db.prepare("SELECT * FROM building_levels WHERE building = ? AND level = ?").bind(building, lv + 1).first(); if (!row) throw new GameError("max_level");
      if (await ilevel(userId) < row.island_level_req) throw new GameError("island_level_too_low");
      if (await db.prepare("SELECT 1 x FROM construction_jobs WHERE user_id = ? AND building = ? AND done = 0").bind(userId, building).first()) throw new GameError("already_upgrading");
      const jid = uid(), mats = row.cost_mat ? JSON.parse(row.cost_mat) : {}, ends = now + row.duration_s;
      const st = [...spend(userId, "gold", row.cost_gold), ledger(userId, "gold", -row.cost_gold, "upgrade_" + building, jid, now)];
      for (const [t, n] of Object.entries(mats)) st.push(...spend(userId, t, n), ledger(userId, t, -n, "upgrade_" + building, jid, now));
      st.push(db.prepare(`INSERT INTO construction_jobs (id,user_id,building,to_level,ends_at,slot) VALUES (?2,?1,?3,?4,?5,${BUILDER_SLOT})`).bind(userId, jid, building, lv + 1, ends));
      return atomic(userId, key, { jobId: jid, building, toLevel: lv + 1, endsAt: ends }, st, now);
    },

    // Construct a NEW building (level 1) at a chosen spot; cells are reserved immediately.
    async build(userId, { building, x, y, key }, now) {
      await this.settle(userId, now); const u = unlocks[building]; if (!u) throw new GameError("not_found");
      if ((await lvls(userId))[building] || await db.prepare("SELECT 1 x FROM construction_jobs WHERE user_id = ? AND building = ? AND done = 0").bind(userId, building).first()) throw new GameError("already_built");
      if (await ilevel(userId) < u.island_level_req) throw new GameError("island_level_too_low"); if (!Number.isInteger(x) || !Number.isInteger(y)) throw new GameError("invalid");
      const c = this.cells(x, y, 2, 2, 0); await this.bounds(userId, c); const jid = uid(), pid = uid(), ends = now + u.duration_s;
      return atomic(userId, key, { jobId: jid, building, endsAt: ends }, [...spend(userId, "gold", u.cost_gold), ledger(userId, "gold", -u.cost_gold, "build_" + building, jid, now),
        db.prepare("INSERT INTO placements (id,user_id,kind,ref,x,y,w,h) VALUES (?,?,'building',?,?,?,2,2)").bind(pid, userId, building, x, y), ...c.list.map(([cx, cy]) => db.prepare("INSERT INTO island_cells (user_id,x,y,obj_id) VALUES (?,?,?,?)").bind(userId, cx, cy, pid)),
        db.prepare(`INSERT INTO construction_jobs (id,user_id,building,to_level,ends_at,slot) VALUES (?2,?1,?3,1,?4,${BUILDER_SLOT})`).bind(userId, jid, building, ends)], now);
    },

    async plant(userId, { slot, crop, key }, now) {
      await this.settle(userId, now);
      const c = await db.prepare("SELECT * FROM crops WHERE id = ?").bind(crop).first(); if (!c) throw new GameError("invalid_crop");
      const fl = (await lvls(userId)).farm ?? 1; if (c.farm_level_req > fl) throw new GameError("crop_locked");
      if (!Number.isInteger(slot) || slot < 0 || slot >= plotCount(fl)) throw new GameError("invalid_plot");
      const ready = now + c.grow_s;
      return atomic(userId, key, { slot, crop, readyAt: ready }, [...spend(userId, "gold", c.seed_price), ledger(userId, "gold", -c.seed_price, "seed", crop, now),
        db.prepare("INSERT INTO farm_plots (user_id,slot,crop_id,planted_at,ready_at) VALUES (?,?,?,?,?)").bind(userId, slot, crop, now, ready)], now);
    },

    async harvest(userId, { key }, now) { // yields computed inside the batch from stored plots; plots are deleted in the same batch -> cannot be harvested twice
      await this.settle(userId, now);
      const due = (await db.prepare("SELECT c.food_type t, SUM(c.yield) n FROM farm_plots p JOIN crops c ON c.id = p.crop_id WHERE p.user_id = ? AND p.ready_at <= ? GROUP BY c.food_type").bind(userId, now).all()).results;
      if (!due.length) throw new GameError("nothing_ready");
      const cap = storageCap((await lvls(userId)).warehouse ?? 1), cur = Object.fromEntries((await db.prepare("SELECT type, amount FROM resources WHERE user_id = ?").bind(userId).all()).results.map(r => [r.type, r.amount]));
      if (due.some(d => (cur["food_" + d.t.toLowerCase()] ?? 0) + d.n > cap)) throw new GameError("storage_full");
      const st = [], SUM = "(SELECT COALESCE(SUM(c.yield),0) FROM farm_plots p JOIN crops c ON c.id = p.crop_id WHERE p.user_id = ?2 AND p.ready_at <= ?1 AND c.food_type = ?3)";
      for (const d of due) { const type = "food_" + d.t.toLowerCase();
        st.push(db.prepare(`INSERT INTO ledger (user_id,type,delta,reason,ref_id,created_at) SELECT ?2, ?4, ${SUM}, 'harvest', NULL, ?1 WHERE ${SUM} > 0`).bind(now, userId, d.t, type),
          db.prepare(`UPDATE resources SET amount = MIN(?5, amount + ${SUM}) WHERE user_id = ?2 AND type = ?4`).bind(now, userId, d.t, type, cap)); }
      st.push(db.prepare("DELETE FROM farm_plots WHERE user_id = ? AND ready_at <= ?").bind(userId, now));
      return atomic(userId, key, { harvested: Object.fromEntries(due.map(d => [d.t, d.n])) }, st, now);
    },

    async collectMine(userId, { key }, now) {
      await this.settle(userId, now);
      const info = await mineInfo(userId, now);
      if (!info.level) throw new GameError("building_required");
      if (!info.pendingGold) throw new GameError("nothing_ready");
      const claimId = uid();
      return atomic(userId, key, { gold: info.pendingGold }, [
        db.prepare("INSERT INTO ledger (user_id,type,delta,reason,ref_id,created_at) SELECT ?2,'gold'," + MINE_PENDING + ",'mine_collect',?3,?1 WHERE " + MINE_PENDING + " > 0").bind(now,userId,claimId),
        db.prepare("UPDATE resources SET amount = amount + COALESCE((SELECT delta FROM ledger WHERE user_id=?1 AND ref_id=?2 AND reason='mine_collect'),0) WHERE user_id=?1 AND type='gold'").bind(userId,claimId),
      ], now);
    },

    async buyMarketFood(userId, { food, key }, now) {
      const levels = await lvls(userId), level = levels.market || 0;
      if (!level) throw new GameError("building_required");
      if (!Object.hasOwn(MARKET_OFFERS, food)) throw new GameError("invalid_food");
      const amount = MARKET_PACK_SIZE, price = MARKET_OFFERS[food], cap = storageCap(levels.warehouse || 1);
      const current = await db.prepare("SELECT amount FROM resources WHERE user_id=? AND type=?").bind(userId, "food_" + food).first();
      if ((current?.amount || 0) + amount > cap) throw new GameError("storage_full");
      const ref = uid();
      return atomic(userId, key, { food, amount, goldSpent:price }, [
        ...spend(userId, "gold", price), ledger(userId, "gold", -price, "market_buy", ref, now),
        db.prepare("INSERT INTO resources (user_id,type,amount) VALUES (?,?,?) ON CONFLICT(user_id,type) DO UPDATE SET amount=amount+excluded.amount").bind(userId, "food_" + food, amount),
        ledger(userId, "food_" + food, amount, "market_buy", ref, now),
      ], now);
    },
    async craftEvoMaterial(userId, { key }, now) {
      const level = (await lvls(userId)).laboratory || 0;
      if (!level) throw new GameError("building_required");
      const cost = 5, output = Math.min(5, 1 + Math.floor((level - 1) / 2)), ref = uid();
      return atomic(userId, key, { essenceSpent:cost, evoMatGained:output }, [
        ...spend(userId, "essence", cost), ledger(userId, "essence", -cost, "lab_craft", ref, now),
        db.prepare("INSERT INTO resources (user_id,type,amount) VALUES (?, 'evo_mat', ?) ON CONFLICT(user_id,type) DO UPDATE SET amount=amount+excluded.amount").bind(userId, output),
        ledger(userId, "evo_mat", output, "lab_craft", ref, now),
      ], now);
    },

    async buyDecor(userId, { item, key }, now) {
      const d = dec[item]; if (!d) throw new GameError("invalid_item"); if (await ilevel(userId) < d.unlock) throw new GameError("island_level_too_low");
      return atomic(userId, key, { item }, [...spend(userId, "gold", d.price), ledger(userId, "gold", -d.price, "decor", item, now),
        db.prepare("INSERT INTO resources (user_id,type,amount) VALUES (?,?,1) ON CONFLICT(user_id,type) DO UPDATE SET amount = amount + 1").bind(userId, "decor_" + item)], now);
    },

    cells(x, y, w, h, rot) { const [W, H] = rot % 180 ? [h, w] : [w, h]; return { W, H, list: Array.from({ length: W * H }, (_, i) => [x + (i % W), y + Math.floor(i / W)]) }; },
    async bounds(userId, c) { const g = gridSize(await ilevel(userId)); if (c.list.some(([x, y]) => x < 0 || y < 0 || x >= g || y >= g)) throw new GameError("out_of_bounds"); },

    async placeDecor(userId, { item, x, y, rot = 0, key }, now) {
      const d = dec[item]; if (!d) throw new GameError("invalid_item"); if (![0, 90, 180, 270].includes(rot) || !Number.isInteger(x) || !Number.isInteger(y)) throw new GameError("invalid");
      const c = this.cells(x, y, d.w, d.h, rot); await this.bounds(userId, c); const pid = uid();
      return atomic(userId, key, { placementId: pid }, [...spend(userId, "decor_" + item, 1),
        db.prepare("INSERT INTO placements (id,user_id,kind,ref,x,y,w,h,rot) VALUES (?,?,'decor',?,?,?,?,?,?)").bind(pid, userId, item, x, y, d.w, d.h, rot),
        ...c.list.map(([cx, cy]) => db.prepare("INSERT INTO island_cells (user_id,x,y,obj_id) VALUES (?,?,?,?)").bind(userId, cx, cy, pid))], now);
    },

    async move(userId, { id, x, y, rot = 0, key }, now) {
      const p = await db.prepare("SELECT * FROM placements WHERE id = ? AND user_id = ?").bind(id, userId).first(); if (!p) throw new GameError("not_found");
      if (![0, 90, 180, 270].includes(rot) || !Number.isInteger(x) || !Number.isInteger(y)) throw new GameError("invalid");
      const c = this.cells(x, y, p.w, p.h, rot); await this.bounds(userId, c);
      return atomic(userId, key, { id, x, y, rot }, [db.prepare("DELETE FROM island_cells WHERE obj_id = ? AND user_id = ?").bind(id, userId),
        ...c.list.map(([cx, cy]) => db.prepare("INSERT INTO island_cells (user_id,x,y,obj_id) VALUES (?,?,?,?)").bind(userId, cx, cy, id)),
        db.prepare("UPDATE placements SET x = ?, y = ?, rot = ? WHERE id = ? AND user_id = ?").bind(x, y, rot, id, userId)], now);
    },

    async removeDecor(userId, { id, key }, now) {
      const p = await db.prepare("SELECT * FROM placements WHERE id = ? AND user_id = ? AND kind = 'decor'").bind(id, userId).first(); if (!p) throw new GameError("not_found");
      return atomic(userId, key, { id }, [db.prepare("DELETE FROM placements WHERE id = ? AND user_id = ?").bind(id, userId), db.prepare("DELETE FROM island_cells WHERE obj_id = ? AND user_id = ?").bind(id, userId),
        db.prepare("INSERT INTO resources (user_id,type,amount) VALUES (?,?,1) ON CONFLICT(user_id,type) DO UPDATE SET amount = amount + 1").bind(userId, "decor_" + p.ref)], now);
    },

    // Play with a monster: friendship + happiness (happy monsters earn up to +20% habitat gold). Once per monster per clock hour.
    async play(userId, { monsterId, key }, now) {
      const m = await db.prepare("SELECT id,personality,happiness,happy_ts FROM monsters WHERE id = ? AND owner_id = ?").bind(monsterId, userId).first(); if (!m) throw new GameError("not_found");
      const h = Math.min(100, Math.round(happinessNow(m, now)) + 25), fr = m.personality === "playful" ? 2 : 1;
      return atomic(userId, key, { monsterId, happiness: h, friendshipGain: fr }, [
        db.prepare("INSERT INTO pet_log (monster_id,bucket) VALUES (?,?)").bind(monsterId, Math.floor(now / 3600)),
        db.prepare("UPDATE monsters SET happiness = MIN(100, MAX(0, happiness - (?1 - happy_ts)/3600.0*2) + 25), happy_ts = ?1, friendship = friendship + ?2 WHERE id = ?3 AND owner_id = ?4").bind(now, fr, monsterId, userId)], now);
    },
  };
  return api;
}
