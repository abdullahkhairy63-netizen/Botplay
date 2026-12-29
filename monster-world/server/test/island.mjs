import assert from "node:assert/strict"; import { fresh, T0, k, err, gold, setRes, runner } from "./util.mjs"; import { satietyNow, makeUnit } from "../src/engine.js"; import { data } from "./util.mjs";
const { test, done } = runner();
const mkUser = async (g, i, tg, el = "Nature") => { const { userId } = await g.createUser({ telegramId: tg, name: "u" + tg, element: el }, T0); return userId; };
const withMonster = async (g, u) => { await g.hatch(u, { eggId: (await g.state(u, T0)).eggs[0].id, key: k() }, T0); return (await g.state(u, T0)).monsters[0]; };

await test("new user starts with 4 buildings placed on the island grid", async () => { const { g, i } = await fresh(); const u = await mkUser(g, i, 1); const v = await i.view(u, T0);
  assert.deepEqual(v.buildings, { farm: 1, hatchery: 1, habitat: 1, warehouse: 1 }); assert.equal(v.placements.length, 4); assert.equal(v.plotCount, 6); assert.equal(v.storageCap, 100); assert.equal(v.grid, 10); });

await test("farm: plant costs gold, not harvestable early, harvest pays once under 5 parallel harvests, plot frees up", async () => { const { db, g, i } = await fresh(); const u = await mkUser(g, i, 2);
  await i.plant(u, { slot: 0, crop: "sunberry", key: k() }, T0); assert.equal(await gold(db, u), 590);
  assert.equal(await err(i.harvest(u, { key: k() }, T0 + 60)), "nothing_ready");
  assert.equal(await err(i.plant(u, { slot: 0, crop: "sunberry", key: k() }, T0 + 1)), "plot_busy"); assert.equal(await gold(db, u), 590);   // rolled back, no charge
  const r = await Promise.all(Array.from({ length: 5 }, () => i.harvest(u, { key: k() }, T0 + 600).then(() => "ok", e => e.code)));
  assert.equal((await g.state(u, T0)).resources.food_fruit, 24); assert.equal((await i.view(u, T0 + 600)).plots.length, 0);
  assert.ok(!(await err(i.plant(u, { slot: 0, crop: "sunberry", key: k() }, T0 + 601)))); });

await test("farm rules: locked crop, invalid plot, insufficient gold, storage cap blocks harvest", async () => { const { db, g, i } = await fresh(); const u = await mkUser(g, i, 3);
  assert.equal(await err(i.plant(u, { slot: 0, crop: "moonroot", key: k() }, T0)), "crop_locked"); assert.equal(await err(i.plant(u, { slot: 6, crop: "sunberry", key: k() }, T0)), "invalid_plot");
  await i.plant(u, { slot: 1, crop: "sunberry", key: k() }, T0); await setRes(db, u, "food_fruit", 99);
  assert.equal(await err(i.harvest(u, { key: k() }, T0 + 600)), "storage_full"); await setRes(db, u, "gold", 5);
  assert.equal(await err(i.plant(u, { slot: 2, crop: "sunberry", key: k() }, T0)), "insufficient_resources"); });

await test("construction: island-level gate, 2 builders, one upgrade per building, timers settle exactly once", async () => { const { db, g, i } = await fresh(); const u = await mkUser(g, i, 4); await setRes(db, u, "gold", 9000);
  assert.equal(await err(i.upgrade(u, { building: "farm", key: k() }, T0)), "island_level_too_low");
  await db.prepare("UPDATE users SET xp = 50 WHERE id = ?").bind(u).run();                       // island level 2
  const a = await i.upgrade(u, { building: "farm", key: k() }, T0); await i.upgrade(u, { building: "hatchery", key: k() }, T0);
  assert.equal(await err(i.upgrade(u, { building: "habitat", key: k() }, T0)), "builders_busy"); assert.equal(await err(i.upgrade(u, { building: "farm", key: k() }, T0)), "already_upgrading");
  assert.equal(await gold(db, u), 9000 - 500 - 600);
  assert.equal((await i.view(u, T0 + 10)).buildings.farm, 1);                                    // timer not finished
  await Promise.all(Array.from({ length: 5 }, () => i.view(u, a.endsAt + 5)));                    // 5 parallel settles
  const v = await i.view(u, a.endsAt + 5); assert.equal(v.buildings.farm, 2); assert.equal(v.islandXp, 50 + 80 * 1 + (v.buildings.hatchery === 2 ? 80 : 0)); assert.equal(v.plotCount, 9); });

await test("mine: starts after construction, accrues capped gold, and parallel claims pay once", async () => {
  const { db, g, i } = await fresh(); const u = await mkUser(g, i, 41);
  await db.prepare("UPDATE users SET xp=200 WHERE id=?").bind(u).run();
  await setRes(db, u, "gold", 5000);
  assert.equal((await i.view(u, T0)).mine.level, 0);
  const job = await i.build(u, { building:"mine", x:5, y:5, key:k() }, T0);
  assert.equal((await i.view(u, job.endsAt - 1)).mine.level, 0);
  assert.equal((await i.view(u, job.endsAt)).mine.pendingGold, 0);
  const at = job.endsAt + 7200;
  assert.equal((await i.view(u, at)).mine.pendingGold, 20);
  const results = await Promise.all(Array.from({length:10}, () => i.collectMine(u, {key:k()}, at).then(()=>"ok",e=>e.code)));
  assert.equal(results.filter(x=>x==="ok").length, 10);
  assert.equal((await db.prepare("SELECT COALESCE(SUM(delta),0) n FROM ledger WHERE user_id=? AND reason='mine_collect'").bind(u).first()).n, 20);
  assert.equal((await i.view(u, at)).mine.pendingGold, 0);
  assert.equal(await err(i.collectMine(u, {key:k()}, at)), "nothing_ready");
  assert.equal(await gold(db,u), 5000 - 700 + 20);
  assert.equal((await i.view(u, at + 100 * 3600)).mine.pendingGold, 80);
});

await test("laboratory: crafts evolution material atomically and prevents parallel overspending", async () => {
  const { db, g, i } = await fresh(); const u = await mkUser(g, i, 42);
  await db.prepare("UPDATE users SET xp=450 WHERE id=?").bind(u).run();
  await setRes(db, u, "gold", 5000); await setRes(db, u, "essence", 5);
  assert.equal(await err(i.craftEvoMaterial(u, {key:k()}, T0)), "building_required");
  const job = await i.build(u, {building:"laboratory",x:5,y:5,key:k()}, T0);
  await i.view(u, job.endsAt);
  assert.equal((await i.view(u, job.endsAt)).laboratory.evoMatOutput, 1);
  const results = await Promise.all(Array.from({length:6}, () => i.craftEvoMaterial(u, {key:k()}, job.endsAt).then(()=>"ok",e=>e.code)));
  assert.equal(results.filter(x=>x==="ok").length, 1);
  assert.equal(results.filter(x=>x==="insufficient_resources").length, 5);
  assert.equal((await g.state(u, job.endsAt)).resources.essence, 0);
  assert.equal((await g.state(u, job.endsAt)).resources.evo_mat, 1);
  assert.equal((await db.prepare("SELECT SUM(delta) n FROM ledger WHERE user_id=? AND reason='lab_craft' AND type='evo_mat'").bind(u).first()).n, 1);
});

await test("placement: collision, bounds, island-level unlocks, stock consumed only on success, atomic move, refund on remove", async () => { const { db, g, i } = await fresh(); const u = await mkUser(g, i, 5); await setRes(db, u, "gold", 5000);
  assert.equal(await err(i.placeDecor(u, { item: "oak_tree", x: 5, y: 5, key: k() }, T0)), "insufficient_resources");        // no stock yet
  await i.buyDecor(u, { item: "oak_tree", key: k() }, T0); await i.buyDecor(u, { item: "oak_tree", key: k() }, T0);
  assert.equal(await err(i.buyDecor(u, { item: "fountain", key: k() }, T0)), "island_level_too_low");
  const p1 = await i.placeDecor(u, { item: "oak_tree", x: 5, y: 5, key: k() }, T0);
  assert.equal(await err(i.placeDecor(u, { item: "oak_tree", x: 5, y: 5, key: k() }, T0)), "cell_occupied");                 // overlap
  assert.equal(await err(i.placeDecor(u, { item: "oak_tree", x: 1, y: 1, key: k() }, T0)), "cell_occupied");                 // on the farm
  assert.equal(await err(i.placeDecor(u, { item: "oak_tree", x: 10, y: 0, key: k() }, T0)), "out_of_bounds");
  assert.equal((await g.state(u, T0)).resources.decor_oak_tree, 1);                                                          // failed placements did not eat stock
  assert.equal(await err(i.move(u, { id: p1.placementId, x: 0, y: 0, key: k() }, T0)), "cell_occupied");
  assert.equal((await db.prepare("SELECT COUNT(*) c FROM island_cells WHERE obj_id=?").bind(p1.placementId).first()).c, 1);   // old cell kept after failed move
  await i.move(u, { id: p1.placementId, x: 6, y: 6, key: k() }, T0); await i.placeDecor(u, { item: "oak_tree", x: 5, y: 5, key: k() }, T0);  // (5,5) is free now
  const farm = (await i.view(u, T0)).placements.find(p => p.ref === "farm"); await i.move(u, { id: farm.id, x: 7, y: 0, rot: 90, key: k() }, T0);
  await i.removeDecor(u, { id: p1.placementId, key: k() }, T0); assert.equal((await g.state(u, T0)).resources.decor_oak_tree, 1); });

await test("race: two parallel placements on the same cell -> exactly one succeeds", async () => { const { db, g, i } = await fresh(); const u = await mkUser(g, i, 6); await setRes(db, u, "decor_oak_tree", 2);
  const r = await Promise.all([1, 2].map(() => i.placeDecor(u, { item: "oak_tree", x: 8, y: 8, key: k() }, T0).then(() => "ok", e => e.code))); assert.deepEqual(r.sort(), ["cell_occupied", "ok"]); assert.equal((await g.state(u, T0)).resources.decor_oak_tree, 1); });

await test("ownership: cannot move or remove another player's objects, or play with their monsters", async () => { const { g, i } = await fresh(); const a = await mkUser(g, i, 7), b = await mkUser(g, i, 8);
  const pid = (await i.view(a, T0)).placements[0].id; assert.equal(await err(i.move(b, { id: pid, x: 9, y: 9, key: k() }, T0)), "not_found");
  const m = await withMonster(g, a); assert.equal(await err(i.play(b, { monsterId: m.id, key: k() }, T0)), "not_found"); });

await test("play: friendship + happiness, once per hour, happy monsters earn more habitat gold", async () => { const { db, g, i } = await fresh(); const u = await mkUser(g, i, 9); const m = await withMonster(g, u);
  await i.play(u, { monsterId: m.id, key: k() }, T0); assert.equal(await err(i.play(u, { monsterId: m.id, key: k() }, T0 + 5)), "already_played");
  const r = await Promise.all([1, 2, 3].map(() => i.play(u, { monsterId: m.id, key: k() }, T0 + 3600).then(() => "ok", e => e.code))); assert.equal(r.filter(x => x === "ok").length, 1);
  const s = (await g.state(u, T0 + 3600)).monsters[0]; assert.ok(s.friendship >= 2 && s.happiness > 0 && ["happy", "content", "peckish"].includes(s.mood));
  await db.prepare("UPDATE monsters SET happiness = 100, happy_ts = ? WHERE id = ?").bind(T0 + 10000, m.id).run();
  const base = Math.floor(20 * (1 + 0.05 * (s.level - 1))); assert.ok(await g.pendingIncome(u, T0 + 10000 + 3600) > (base)); });

await test("personality effects: lazy hungers slower, greedy gets +20% favorite food, brave hits harder", async () => { const { db, g, i } = await fresh(); const u = await mkUser(g, i, 10); const m = await withMonster(g, u);
  const row = { satiety: 80, satiety_ts: T0, personality: "lazy" }; assert.equal(satietyNow(row, T0 + 36000), 80 - 7.5); assert.equal(satietyNow({ ...row, personality: "playful" }, T0 + 36000), 70);
  await db.prepare("UPDATE monsters SET personality='greedy', satiety=50, satiety_ts=? WHERE id=?").bind(T0, m.id).run(); const f = await g.feed(u, { monsterId: m.id, key: k() }, T0); assert.equal(f.satietyGain, 12);
  const sp = data.species.find(s => s.id === "emberpup"), mm = { id: "a", level: 5, stage: 1, gene_vigor: 10, gene_might: 10, gene_guard: 10, gene_swift: 10 };
  assert.ok(makeUnit(sp, { ...mm, personality: "brave" }, []).atk > makeUnit(sp, { ...mm, personality: "playful" }, []).atk); });

await test("market: requires construction, sells food packs atomically, respects warehouse capacity and gold", async () => {
  const { db, g, i } = await fresh(); const u = await mkUser(g, i, 43);
  await db.prepare("UPDATE users SET xp=800 WHERE id=?").bind(u).run();
  await setRes(db, u, "gold", 5000);
  assert.equal(await err(i.buyMarketFood(u, {food:"fruit",key:k()}, T0)), "building_required");
  const job = await i.build(u, {building:"market",x:5,y:5,key:k()}, T0);
  await i.view(u, job.endsAt);
  const bought = await i.buyMarketFood(u, {food:"fruit",key:k()}, job.endsAt);
  assert.deepEqual(bought, {food:"fruit",amount:5,goldSpent:50});
  assert.equal((await g.state(u, job.endsAt)).resources.food_fruit, 25);
  assert.equal(await gold(db,u), 5000 - 600 - 50);
  assert.equal(await err(i.buyMarketFood(u, {food:"unknown",key:k()}, job.endsAt)), "invalid_food");
  await setRes(db,u,"food_fruit",98);
  assert.equal(await err(i.buyMarketFood(u, {food:"fruit",key:k()}, job.endsAt)), "storage_full");
  await setRes(db,u,"gold",1); await setRes(db,u,"food_grain",0);
  assert.equal(await err(i.buyMarketFood(u, {food:"grain",key:k()}, job.endsAt)), "insufficient_resources");
  assert.equal((await g.state(u,job.endsAt)).resources.food_grain,0);
});

done();
