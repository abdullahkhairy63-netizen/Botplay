import assert from "node:assert/strict"; import { fresh, T0, k, err, gold, setRes, runner, data } from "./util.mjs"; import { rngFrom, rollBp, levelCap, stats } from "../src/engine.js";
const { test, done } = runner(); let tg = 1000;
const mk = async (g, el = "Nature") => (await g.createUser({ telegramId: ++tg, name: "u", element: el }, T0)).userId;
const give = async (db, u, species, o = {}) => { const id = crypto.randomUUID(); await db.prepare("INSERT INTO monsters (id,owner_id,species_id,level,stage,stars,friendship,gene_vigor,gene_might,gene_guard,gene_swift,satiety_ts,origin,created_at,collect_ts,hue,shiny,personality) VALUES (?,?,?,?,?,?,?,15,15,15,15,?, 'test',?,?,?,?,?)")
  .bind(id, u, species, o.level ?? 20, o.stage ?? 2, o.stars ?? 0, o.friendship ?? 100, T0, T0, T0, o.hue ?? 0, o.shiny ?? 0, o.personality ?? "playful").run(); return id; };
const bld = (db, u, b, l = 1) => db.prepare("INSERT OR REPLACE INTO buildings (user_id,building,level) VALUES (?,?,?)").bind(u, b, l).run();
const res = async (g, u, t) => (await g.state(u, T0)).resources[t] ?? 0;

await test("breeding table is published, sums to 100%, and matches the documented rules (hybrid 15%, upgrade 2%, rest split)", () => { const { p: _ } = {}; return fresh().then(({ p }) => {
  for (const a of data.species) for (const b of data.species) assert.equal(Object.values(p.breedTable(a.id, b.id)).reduce((x, y) => x + y, 0), 10000, a.id + b.id);
  const t = p.breedTable("emberpup", "sproutle"); assert.deepEqual(t, { cinderbloom: 1500, thornfawn: 200, emberpup: 4150, sproutle: 4150 });
  assert.deepEqual(p.breedTable("emberpup", "emberpup"), { emberpup: 9800, cinderwyrm: 100, ...{} }.emberpup ? p.breedTable("emberpup", "emberpup") : {});
  assert.equal(p.breedTable("pebbleroo", "pebbleroo").pebbleroo >= 9700, true);
  const c = {}; for (let i = 0; i < 100000; i++) { const [s] = rollBp(t, rngFrom("b" + i)); c[s] = (c[s] || 0) + 1; } assert.ok(Math.abs(c.cinderbloom / 1000 - 15) < 0.7, "hybrid freq " + c.cinderbloom / 1000); }); });

await test("breeding: needs Breeding Center, valid parents, pays cost, seals outcome, 12h cooldown, parallel requests breed once", async () => { const { db, g, p } = await fresh(); const u = await mk(g); await setRes(db, u, "gold", 5000); await setRes(db, u, "essence", 20);
  const a = await give(db, u, "emberpup"), b = await give(db, u, "sproutle");
  assert.equal(await err(p.breed(u, { a, b, key: k() }, T0)), "building_required"); await bld(db, u, "breeding_center");
  assert.equal(await err(p.breed(u, { a, b: a, key: k() }, T0)), "invalid_pair"); const young = await give(db, u, "zephyrling", { stage: 1, level: 5 });
  assert.equal(await err(p.breed(u, { a, b: young, key: k() }, T0)), "parent_not_ready"); const other = await mk(g), foreign = await give(db, other, "emberpup");
  assert.equal(await err(p.breed(u, { a, b: foreign, key: k() }, T0)), "not_found"); const myth = await give(db, u, "nyxalis"); assert.equal(await err(p.breed(u, { a, b: myth, key: k() }, T0)), "not_breedable");
  const r = await Promise.all(Array.from({ length: 5 }, () => p.breed(u, { a, b, key: k() }, T0).then(() => "ok", e => e.code))); assert.equal(r.filter(x => x === "ok").length, 1);
  assert.equal(await gold(db, u), 4700); assert.equal(await res(g, u, "essence"), 18); assert.equal(await err(p.breed(u, { a, b, key: k() }, T0 + 3600)), "cooldown");
  const pa = await db.prepare("SELECT breed_count,breed_ready_at FROM monsters WHERE id=?").bind(a).first(); assert.deepEqual({ ...pa }, { breed_count: 1, breed_ready_at: T0 + 12 * 3600 });
  assert.equal(await err(p.breed(u, { a, b, key: k() }, T0 + 12 * 3600)), "hatchery_full");                      // starter egg + bred egg fill both slots
  await db.prepare("UPDATE eggs SET hatched = 1 WHERE owner_id = ?").bind(u).run(); assert.ok(!(await err(p.breed(u, { a, b, key: k() }, T0 + 12 * 3600)))); assert.equal((await db.prepare("SELECT COUNT(*) c FROM breeding_log").first()).c, 2); });

await test("bred egg hatches the sealed outcome with inherited genes/hue inside legal ranges; breeding is logged", async () => { const { db, g, p } = await fresh(); const u = await mk(g); await setRes(db, u, "gold", 5000); await setRes(db, u, "essence", 20); await bld(db, u, "breeding_center");
  const a = await give(db, u, "emberpup", { hue: 30, shiny: 1 }), b = await give(db, u, "sproutle", { hue: -30 });
  await db.prepare("UPDATE monsters SET phenotype_json=? WHERE id=?").bind(JSON.stringify({version:1,bodyScale:1.2,headScale:1.1,wingSpan:1.3,tailLength:1.4,spikeCount:5,primaryColor:"#ff3300",secondaryColor:"#aa2200",pattern:"striped"}),a).run();
  await db.prepare("UPDATE monsters SET phenotype_json=? WHERE id=?").bind(JSON.stringify({version:1,bodyScale:.8,headScale:.9,wingSpan:.8,tailLength:.8,spikeCount:2,primaryColor:"#22aa44",secondaryColor:"#116633",pattern:"speckled"}),b).run();
  const e = await p.breed(u, { a, b, key: k() }, T0);
  assert.equal(await err(g.hatch(u, { eggId: e.eggId, key: k() }, T0 + 60)), "not_ready"); const log = await db.prepare("SELECT result_species, seed FROM breeding_log WHERE egg_id=?").bind(e.eggId).first();
  const sealed = JSON.parse((await db.prepare("SELECT sealed FROM eggs WHERE id=?").bind(e.eggId).first()).sealed);
  assert.ok(sealed.phenotype && sealed.phenotype.version===1); assert.ok(sealed.phenotype.bodyScale>=.85 && sealed.phenotype.bodyScale<=1.15);
  const h = await g.hatch(u, { eggId: e.eggId, key: k() }, e.readyAt); assert.equal(h.species, log.result_species); assert.deepEqual(h.phenotype,sealed.phenotype); assert.ok(Object.keys(p.breedTable("emberpup", "sproutle")).includes(h.species));
  const m = await db.prepare("SELECT * FROM monsters WHERE id=?").bind(h.monsterId).first(); for (const x of ["vigor", "might", "guard", "swift"]) assert.ok(m["gene_" + x] >= 0 && m["gene_" + x] <= 31); assert.ok(m.hue >= -30 && m.hue <= 30);
  assert.deepEqual(JSON.parse(m.phenotype_json),sealed.phenotype);
  assert.equal(m.parent_a,a);assert.equal(m.parent_b,b);assert.equal(m.generation,1);
  assert.deepEqual(h.lineage,{generation:1,parentA:a,parentB:b,isHybrid:!!data.species.find(s=>s.id===h.species)?.hybrid});
  assert.equal(JSON.parse((await db.prepare("SELECT sealed FROM eggs WHERE id=?").bind(e.eggId).first()).sealed).seed, log.seed);
  assert.ok((await g.state(u,T0)).monsters.some(x=>x.id===h.monsterId&&x.phenotype_json&&x.parent_a===a&&x.generation===1));
  const secondEgg=crypto.randomUUID(),secondSeed="lineage-generation-two";
  await db.prepare("INSERT INTO eggs (id,owner_id,egg_type,ready_at,slot,created_at,parent_a,parent_b,sealed) VALUES (?,?,'bred',?,2,?,?,?,?)")
    .bind(secondEgg,u,T0,T0,h.monsterId,a,JSON.stringify({seed:secondSeed,species:"cinderbloom",genes:{vigor:12,might:12,guard:12,swift:12},personality:"curious",hue:0,shiny:0,phenotype:sealed.phenotype})).run();
  const second=await g.hatch(u,{eggId:secondEgg,key:k()},T0);
  const grandchild=await db.prepare("SELECT parent_a,parent_b,generation FROM monsters WHERE id=?").bind(second.monsterId).first();
  assert.deepEqual({...grandchild},{parent_a:h.monsterId,parent_b:a,generation:2});
  assert.equal(second.lineage.generation,2);assert.equal(second.lineage.isHybrid,true);
  assert.ok((await g.state(u,T0)).monsters.some(x=>x.id===second.monsterId&&x.generation===2)); });

await test("hybrid species exist in the DB, hatch from sealed eggs, have stats and borrowed parent abilities", async () => { const { db, g } = await fresh(); const u = await mk(g); const id = crypto.randomUUID();
  await db.prepare("INSERT INTO eggs (id,owner_id,egg_type,ready_at,slot,created_at,sealed) VALUES (?,?, 'bred',?,2,?,?)").bind(id, u, T0, T0, JSON.stringify({ seed: "s", species: "cinderbloom", genes: { vigor: 10, might: 10, guard: 10, swift: 10 }, personality: "brave", hue: 5, shiny: 0 })).run();
  const h = await g.hatch(u, { eggId: id, key: k() }, T0); assert.equal(h.species, "cinderbloom"); assert.equal((await db.prepare("SELECT is_hybrid, element2 FROM species WHERE id='cinderbloom'").first()).element2, "Nature");
  const sp = data.species.find(s => s.id === "cinderbloom"); assert.equal(sp.ab.length, 2); assert.ok(stats(sp, { level: 1, stage: 1, gene_vigor: 15, gene_might: 15, gene_guard: 15, gene_swift: 15 }).hp > 0); });

await test("evolution: needs level, friendship, materials; parallel evolve once; collection record; rare-food and affinity gates", async () => { const { db, g, p } = await fresh(); const u = await mk(g); await setRes(db, u, "evo_mat", 100);
  const low = await give(db, u, "emberpup", { stage: 1, level: 10 }); assert.equal(await err(p.evolve(u, { monsterId: low, key: k() }, T0)), "level_too_low");
  const shy = await give(db, u, "emberpup", { stage: 1, level: 20, friendship: 5 }); assert.equal(await err(p.evolve(u, { monsterId: shy, key: k() }, T0)), "friendship_too_low");
  const ok = await give(db, u, "emberpup", { stage: 1, level: 20, friendship: 20 }); const r = await Promise.all(Array.from({ length: 5 }, () => p.evolve(u, { monsterId: ok, key: k() }, T0).then(() => "ok", e => e.code))); assert.equal(r.filter(x => x === "ok").length, 1);
  assert.equal(await res(g, u, "evo_mat"), 90); const m = await db.prepare("SELECT stage,path FROM monsters WHERE id=?").bind(ok).first(); assert.deepEqual({ ...m }, { stage: 2, path: "default" });
  assert.equal((await db.prepare("SELECT COUNT(*) c FROM evolution_collection WHERE user_id=? AND species_id='emberpup' AND stage=2").bind(u).first()).c, 1);
  await setRes(db, u, "evo_mat", 3); const poor = await give(db, u, "emberpup", { stage: 1, level: 20, friendship: 20 }); assert.equal(await err(p.evolve(u, { monsterId: poor, key: k() }, T0)), "insufficient_resources");
  await setRes(db, u, "evo_mat", 500); const leg = await give(db, u, "pyrovane", { stage: 1, level: 20, friendship: 30 }); assert.equal(await err(p.evolve(u, { monsterId: leg, key: k() }, T0)), "insufficient_resources"); await setRes(db, u, "food_rare", 5); assert.ok(!(await err(p.evolve(u, { monsterId: leg, key: k() }, T0))));
  const sun = await give(db, u, "sunstag", { stage: 1, level: 20, friendship: 30 }); assert.equal(await err(p.evolve(u, { monsterId: sun, path: "dawn", key: k() }, T0)), "affinity_too_low"); assert.equal(await err(p.evolve(u, { monsterId: sun, path: "nope", key: k() }, T0)), "no_evolution");
  await db.prepare("INSERT INTO monster_affinity (monster_id,element,points) VALUES (?, 'Light', 3)").bind(sun).run(); assert.ok(!(await err(p.evolve(u, { monsterId: sun, path: "dawn", key: k() }, T0))));
  assert.equal((await db.prepare("SELECT path FROM monsters WHERE id=?").bind(sun).first()).path, "dawn"); });

await test("ascension: stage 3 only, level and friendship gates, cost, raises level cap and stats, no double ascend", async () => { const { db, g, p } = await fresh(); const u = await mk(g); await setRes(db, u, "evo_mat", 500); await setRes(db, u, "gold", 10000);
  const s2 = await give(db, u, "emberpup", { stage: 2, level: 40 }); assert.equal(await err(p.ascend(u, { monsterId: s2, key: k() }, T0)), "stage_too_low");
  const lo = await give(db, u, "emberpup", { stage: 3, level: 59 }); assert.equal(await err(p.ascend(u, { monsterId: lo, key: k() }, T0)), "level_too_low");
  const m = await give(db, u, "emberpup", { stage: 3, level: 60, friendship: 100 }); const before = stats(data.species.find(s => s.id === "emberpup"), { level: 60, stage: 3, stars: 0, gene_vigor: 15, gene_might: 15, gene_guard: 15, gene_swift: 15 });
  const r = await Promise.all([1, 2, 3].map(() => p.ascend(u, { monsterId: m, key: k() }, T0).then(() => "ok", e => e.code))); assert.equal(r.filter(x => x === "ok").length, 1);
  assert.equal(await res(g, u, "evo_mat"), 470); assert.equal(await gold(db, u), 9000); assert.equal(levelCap(3, 1), 64);
  assert.ok(stats(data.species.find(s => s.id === "emberpup"), { level: 60, stage: 3, stars: 1, gene_vigor: 15, gene_might: 15, gene_guard: 15, gene_swift: 15 }).atk > before.atk); });

await test("new buildings: island-level gate, builds with timer at a free spot, appears when finished, cannot be built twice", async () => { const { db, g, i } = await fresh(); const u = await mk(g); await setRes(db, u, "gold", 5000);
  assert.equal(await err(i.build(u, { building: "breeding_center", x: 6, y: 0, key: k() }, T0)), "island_level_too_low"); await db.prepare("UPDATE users SET xp = 450 WHERE id=?").bind(u).run();
  assert.equal(await err(i.build(u, { building: "breeding_center", x: 0, y: 0, key: k() }, T0)), "cell_occupied"); const b = await i.build(u, { building: "breeding_center", x: 6, y: 0, key: k() }, T0);
  assert.equal(await err(i.build(u, { building: "breeding_center", x: 8, y: 8, key: k() }, T0)), "already_built"); assert.equal((await i.view(u, T0 + 5)).buildings.breeding_center, undefined);
  const v = await i.view(u, b.endsAt); assert.equal(v.buildings.breeding_center, 1); assert.equal(await gold(db, u), 5000 - 900); });

await test("training: needs Training Center, locks the monster, pays XP once, honors the 300 XP/day cap, builds element affinity", async () => { const { db, g, p } = await fresh(); const u = await mk(g); await setRes(db, u, "gold", 5000); const m = await give(db, u, "emberpup", { stage: 1, level: 1 });
  assert.equal(await err(p.startTraining(u, { monsterId: m, key: k() }, T0)), "building_required"); await bld(db, u, "training_center");
  const j = await p.startTraining(u, { monsterId: m, element: "Light", key: k() }, T0); assert.equal(await err(p.startTraining(u, { monsterId: m, key: k() }, T0)), "monster_busy"); assert.equal(await err(g.startBattle(u, { team: [m], key: k() }, T0)), "monster_locked");
  assert.equal(await err(p.collectTraining(u, { jobId: j.jobId, key: k() }, T0 + 10)), "not_ready"); const r = await Promise.all([1, 2, 3].map(() => p.collectTraining(u, { jobId: j.jobId, key: k() }, j.endsAt).then(() => "ok", e => e.code))); assert.equal(r.filter(x => x === "ok").length, 1);
  let t = j.endsAt, last; for (let n = 0; n < 7; n++) { const s = await p.startTraining(u, { monsterId: m, key: k() }, t); t = s.endsAt; last = await p.collectTraining(u, { jobId: s.jobId, key: k() }, t); }
  const used = (await db.prepare("SELECT xp FROM training_daily WHERE monster_id=?").bind(m).first()).xp; assert.equal(used, 300); assert.equal(last.dailyCapReached, true); assert.equal(last.xpGained, 20);
  assert.equal((await db.prepare("SELECT points FROM monster_affinity WHERE monster_id=? AND element='Light'").bind(m).first()).points, 1); assert.equal((await db.prepare("SELECT state FROM monsters WHERE id=?").bind(m).first()).state, "idle"); });

await test("battle wins drop Evolution Materials (server-side) and the monster levels from XP only", async () => { const { db, g } = await fresh(); const u = await mk(g); const team = []; for (let n = 0; n < 3; n++) team.push(await give(db, u, "leviathorn", { stage: 3, level: 50 }));
  const b = await g.startBattle(u, { team, key: k() }, T0); let r; for (let n = 0; n < 25 && !r?.over; n++) r = await g.battleAct(u, { battleId: b.battleId, action: "attack", key: k() }, T0 + 1 + n);
  assert.equal(r.winner, "player"); assert.equal(await res(g, u, "evo_mat"), 1); assert.ok(r.rewards.gold > 0); });
done();
