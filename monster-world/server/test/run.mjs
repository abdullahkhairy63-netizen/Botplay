import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { d1Shim } from "./d1shim.mjs";
import { createGame, view } from "../src/service.js";
import { EGGS, rngFrom, rollBp, newBattle, step, makeUnit, teamSynergy } from "../src/engine.js";

const root = new URL("../../", import.meta.url);
const species = JSON.parse(readFileSync(new URL("data/species.json", root))).species;
const abilities = JSON.parse(readFileSync(new URL("data/abilities.json", root))).abilities;
const crops = JSON.parse(readFileSync(new URL("data/crops.json", root))).crops, buildingLevels = JSON.parse(readFileSync(new URL("data/building_levels.json", root))).building_levels;
const fresh = async () => { const db = d1Shim(); db.exec(readFileSync(new URL("db/schema.sql", root), "utf8")); const g = createGame(db, { species, abilities, crops, buildingLevels }); await g.seedData(); return { db, g }; };
const T0 = 1_800_000_000; let n = 0; const k = () => "key" + (++n);
const rows = []; const test = async (name, fn) => { try { await fn(); rows.push(["PASS", name]); } catch (e) { rows.push(["FAIL", name, e.stack.split("\n").slice(0, 3).join(" | ")]); } };
const gold = async (db, u) => (await db.prepare("SELECT amount FROM resources WHERE user_id=? AND type='gold'").bind(u).first()).amount;
const err = async p => { try { await p; return null; } catch (e) { return e.code ?? e.message; } };

await test("published egg odds sum to exactly 100% for every egg type", () => { for (const [t, e] of Object.entries(EGGS)) assert.equal(Object.values(e.odds).reduce((a, b) => a + b, 0), 10000, t); });

await test("wild egg: 200k seeded rolls match published odds within 0.5 percentage points", () => {
  const c = {}; for (let i = 0; i < 200000; i++) { const [r] = rollBp(EGGS.wild.odds, rngFrom("s" + i)); c[r] = (c[r] || 0) + 1; }
  for (const [r, bp] of Object.entries(EGGS.wild.odds)) assert.ok(Math.abs((c[r] || 0) / 2000 - bp / 100) < 0.5, `${r}: ${((c[r]||0)/2000).toFixed(2)}% vs ${bp/100}%`);
});

await test("new user gets free starter egg; hatch gives a Common of the chosen element; hatch is logged & replayable", async () => {
  const { db, g } = await fresh(); const { userId } = await g.createUser({ telegramId: 1, name: "A", element: "Fire" }, T0);
  assert.equal((await g.createUser({ telegramId: 1, name: "A" }, T0)).existing, true);
  const egg = (await g.state(userId, T0)).eggs[0]; const r = await g.hatch(userId, { eggId: egg.id, key: k() }, T0);
  assert.equal(r.species, "emberpup"); assert.equal(r.rarity, "Common");
  const log = await db.prepare("SELECT seed,roll,species_id FROM hatch_log WHERE egg_id=?").bind(egg.id).first();
  const [rar, roll] = rollBp(EGGS.starter.odds, rngFrom(log.seed)); assert.equal(roll, log.roll); assert.equal(rar, "Common");
});

await test("buy egg: charged once, replayed key does not double-charge, poor player is rejected with no side effects", async () => {
  const { db, g } = await fresh(); const { userId } = await g.createUser({ telegramId: 2, name: "B" }, T0);
  const key = k(); const a = await g.buyEgg(userId, { type: "wild", key }, T0), b = await g.buyEgg(userId, { type: "wild", key }, T0);
  assert.equal(b.replayed, true); assert.equal(a.eggId, b.eggId); assert.equal(await gold(db, userId), 400);
  await db.prepare("UPDATE resources SET amount=100 WHERE user_id=? AND type='gold'").bind(userId).run();
  const before = (await db.prepare("SELECT COUNT(*) c FROM eggs").first()).c;
  assert.equal(await err(g.buyEgg(userId, { type: "wild", key: k() }, T0)), "insufficient_resources");
  assert.equal((await db.prepare("SELECT COUNT(*) c FROM eggs").first()).c, before); assert.equal(await gold(db, userId), 100);
});

await test("race: 10 parallel egg purchases with 3 eggs of gold and 2 hatchery slots -> never negative gold, never more than the free slots", async () => {
  const { db, g } = await fresh(); const { userId } = await g.createUser({ telegramId: 3, name: "C" }, T0);
  const egg = (await g.state(userId, T0)).eggs[0]; await g.hatch(userId, { eggId: egg.id, key: k() }, T0); // free slot 1
  const res = await Promise.all(Array.from({ length: 10 }, () => g.buyEgg(userId, { type: "wild", key: k() }, T0).then(() => "ok", e => e.code)));
  const ok = res.filter(x => x === "ok").length, open = (await db.prepare("SELECT COUNT(*) c FROM eggs WHERE owner_id=? AND hatched=0").bind(userId).first()).c;
  assert.equal(ok, 2); assert.equal(open, 2); assert.equal(await gold(db, userId), 200); assert.ok(res.includes("hatchery_full"));
});

await test("race: 5 parallel hatches of one egg -> exactly one monster", async () => {
  const { db, g } = await fresh(); const { userId } = await g.createUser({ telegramId: 4, name: "D" }, T0);
  const egg = (await g.state(userId, T0)).eggs[0];
  const res = await Promise.all(Array.from({ length: 5 }, () => g.hatch(userId, { eggId: egg.id, key: k() }, T0).then(() => "ok", e => e.code)));
  assert.equal(res.filter(x => x === "ok").length, 1); assert.equal((await db.prepare("SELECT COUNT(*) c FROM monsters WHERE owner_id=?").bind(userId).first()).c, 1);
});

await test("ownership + timers: cannot hatch someone else's egg or an unfinished egg", async () => {
  const { g } = await fresh(); const a = (await g.createUser({ telegramId: 5, name: "E" }, T0)).userId, b = (await g.createUser({ telegramId: 6, name: "F" }, T0)).userId;
  const egg = (await g.state(a, T0)).eggs[0]; assert.equal(await err(g.hatch(b, { eggId: egg.id, key: k() }, T0)), "not_found");
  const w = await g.buyEgg(a, { type: "wild", key: k() }, T0); assert.equal(await err(g.hatch(a, { eggId: w.eggId, key: k() }, T0 + 60)), "not_ready");
  assert.ok(!(await err(g.hatch(a, { eggId: w.eggId, key: k() }, T0 + 1800))));
});

await test("habitat income: server-computed, capped at 8h, 10 parallel collects pay exactly once", async () => {
  const { db, g } = await fresh(); const { userId } = await g.createUser({ telegramId: 7, name: "G", element: "Nature" }, T0);
  await g.hatch(userId, { eggId: (await g.state(userId, T0)).eggs[0].id, key: k() }, T0);
  assert.equal(await g.pendingIncome(userId, T0 + 3600), 20);
  assert.equal(await g.pendingIncome(userId, T0 + 3600 * 100), 160);               // 8h cap x 20 gold/h
  const res = await Promise.all(Array.from({ length: 10 }, () => g.collectIncome(userId, { key: k() }, T0 + 7200).then(() => "ok", e => e.code)));
  assert.equal(await gold(db, userId), 600 + 40);                                   // exactly 2h x 20, once
  assert.equal(await g.pendingIncome(userId, T0 + 7200), 0);
});

await test("feeding: satiety rises by preference, food is consumed, empty storage is rejected", async () => {
  const { db, g } = await fresh(); const { userId } = await g.createUser({ telegramId: 8, name: "H", element: "Nature" }, T0);
  await g.hatch(userId, { eggId: (await g.state(userId, T0)).eggs[0].id, key: k() }, T0);
  const m = (await g.state(userId, T0)).monsters[0];                               // sproutle: favorite Root
  await db.prepare("UPDATE monsters SET personality = 'playful' WHERE id = ?").bind(m.id).run();   // personality is random at hatch; pin it so the arithmetic below is exact
  await g.feed(userId, { monsterId: m.id, key: k() }, T0 + 3600 * 10);
  const s = (await db.prepare("SELECT satiety FROM monsters WHERE id=?").bind(m.id).first()).satiety; assert.equal(s, 80 - 10 + 10);
  assert.equal((await g.state(userId, T0)).resources.food_root, 19);
  await db.prepare("UPDATE resources SET amount=0 WHERE user_id=? AND type='food_root'").bind(userId).run();
  assert.equal(await err(g.feed(userId, { monsterId: m.id, key: k() }, T0)), "insufficient_resources");
});

await test("daily and weekly missions track real actions, achievements persist, and claims pay once", async () => {
  const { db, g } = await fresh();
  const { userId } = await g.createUser({ telegramId: 888, name: "Objective Player", element: "Nature" }, T0);
  const starter=(await g.state(userId,T0)).eggs[0];
  const before=await gold(db,userId);
  await g.hatch(userId,{eggId:starter.id,key:k()},T0);
  const monster=(await g.state(userId,T0)).monsters[0];
  for(let i=0;i<3;i++) await g.feed(userId,{monsterId:monster.id,food:"root",key:k()},T0+10+i);
  const board=await g.objectiveBoard(userId,T0+20);
  assert.equal(board.daily.find(x=>x.id==="hatch_1").progress,1);
  assert.equal(board.daily.find(x=>x.id==="feed_3").progress,3);
  assert.equal(board.weekly.find(x=>x.id==="hatch_5").progress,1);
  assert.equal(board.achievements.find(x=>x.id==="first_hatch").progress,1);
  assert.equal(await err(g.claimObjective(userId,{type:"daily",id:"battle_1",key:k()},T0+20)),"objective_not_complete");
  const reward=await g.claimObjective(userId,{type:"daily",id:"hatch_1",key:k()},T0+20);
  assert.deepEqual(reward.reward,{gold:100});
  assert.equal(await gold(db,userId),before+100);
  assert.equal(await err(g.claimObjective(userId,{type:"daily",id:"hatch_1",key:k()},T0+21)),"objective_already_claimed");
  const achievement=await g.claimObjective(userId,{type:"achievement",id:"first_hatch",key:k()},T0+21);
  assert.deepEqual(achievement.reward,{gold:250,gems:10});
  assert.equal((await g.state(userId,T0+21)).resources.gems,35);
  const tomorrow=await g.objectiveBoard(userId,T0+86400);
  assert.equal(tomorrow.daily.find(x=>x.id==="hatch_1").progress,0);
  assert.equal(tomorrow.weekly.find(x=>x.id==="hatch_5").progress,1);
  assert.equal(tomorrow.achievements.find(x=>x.id==="first_hatch").progress,1);
  const monday=await g.objectiveBoard(userId,T0+3*86400);
  assert.equal(monday.weekly.find(x=>x.id==="hatch_5").progress,0);
  assert.equal(monday.achievements.find(x=>x.id==="first_hatch").progress,1);
});


await test("daily login streak rewards are UTC-based, unique per day, consecutive, and reset after a missed day", async () => {
  const { db, g } = await fresh();
  const { userId } = await g.createUser({ telegramId: 777, name: "Streak Player", element: "Nature" }, T0);
  const day = n => new Date(n * 1000).toISOString().slice(0,10);
  const start = await g.loginStatus(userId,T0);
  assert.equal(start.currentStreak,0);
  assert.equal(start.nextStreakDay,1);
  assert.equal(start.claimedToday,false);
  const firstKey=k();
  const first = await g.claimLogin(userId,{key:firstKey},T0);
  assert.equal(first.streakDay,1);
  assert.deepEqual(first.reward,{gold:100,gems:0,evo_mat:0});
  assert.equal(await gold(db,userId),700);
  assert.equal(await err(g.claimLogin(userId,{key:k()},T0+20)),"login_already_claimed");
  const retry = await g.claimLogin(userId,{key:firstKey},T0+30);
  assert.equal(retry.replayed,true);
  assert.equal(retry.streakDay,1);
  const tomorrow = T0+86400;
  const second = await g.claimLogin(userId,{key:k()},tomorrow);
  assert.equal(second.streakDay,2);
  assert.deepEqual(second.reward,{gold:150,gems:0,evo_mat:0});
  const status = await g.loginStatus(userId,tomorrow+5);
  assert.equal(status.currentStreak,2);
  assert.equal(status.bestStreak,2);
  assert.equal(status.claimedToday,true);
  assert.equal(status.nextStreakDay,2);
  const skipped = T0+3*86400;
  const afterSkip = await g.loginStatus(userId,skipped);
  assert.equal(afterSkip.currentStreak,0);
  assert.equal(afterSkip.nextStreakDay,1);
  const reset = await g.claimLogin(userId,{key:k()},skipped);
  assert.equal(reset.streakDay,1);
  const best = await g.loginStatus(userId,skipped);
  assert.equal(best.currentStreak,1);
  assert.equal(best.bestStreak,2);
  assert.equal(best.lastClaimDay,day(skipped));
});
await test("daily login reward cycle pays the seventh-day milestone exactly once", async () => {
  const { db, g } = await fresh();
  const { userId } = await g.createUser({ telegramId: 778, name: "Seven Day Player" }, T0);
  let result;
  for(let i=0;i<7;i++) result=await g.claimLogin(userId,{key:k()},T0+i*86400);
  assert.equal(result.streakDay,7);
  assert.deepEqual(result.reward,{gold:500,gems:2,evo_mat:0});
  assert.equal(await gold(db,userId),600+100+150+200+300+500);
  assert.equal((await g.state(userId,T0+6*86400)).resources.gems,32);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM login_claims WHERE user_id=?").bind(userId).first()).n,7);
});

await test("battle: server-side result, locks, energy, rewards paid once, no actions after the end, no double-act race", async () => {
  const { db, g } = await fresh(); const { userId } = await g.createUser({ telegramId: 9, name: "I", element: "Nature" }, T0);
  const intruder = (await g.createUser({ telegramId: 10, name: "J" }, T0)).userId;
  await g.hatch(userId, { eggId: (await g.state(userId, T0)).eggs[0].id, key: k() }, T0);
  const m = (await g.state(userId, T0)).monsters[0];
  assert.equal(await err(g.startBattle(intruder, { team: [m.id], key: k() }, T0)), "not_found");   // can't use others' monsters
  const b = await g.startBattle(userId, { team: [m.id], key: k() }, T0);
  assert.equal(await err(g.startBattle(userId, { team: [m.id], key: k() }, T0)), "monster_locked");  // one battle at a time
  assert.equal((await g.state(userId, T0)).wildEnergy, 29);
  const first = await Promise.all([1, 2].map(() => g.battleAct(userId, { battleId: b.battleId, action: "attack", key: k() }, T0 + 1).then(() => "ok", e => e.code)));
  assert.deepEqual(first.sort(), ["conflict", "ok"]);                                                 // concurrent double action: one wins
  let r; for (let i = 0; i < 30 && !r?.over; i++) r = await g.battleAct(userId, { battleId: b.battleId, action: "attack", key: k() }, T0 + 2 + i);
  assert.equal(r.over, true); const goldNow = await gold(db, userId);
  assert.equal(goldNow, 600 + (r.winner === "player" ? r.rewards.gold : 0));
  assert.equal(await err(g.battleAct(userId, { battleId: b.battleId, action: "attack", key: k() }, T0 + 99)), "battle_over");
  assert.equal((await db.prepare("SELECT COUNT(*) c FROM monster_locks").first()).c, 0);
  assert.equal((await db.prepare("SELECT state FROM monsters WHERE id=?").bind(m.id).first()).state, "idle");
  assert.ok(!(await err(g.startBattle(userId, { team: [m.id], key: k() }, T0 + 100))));              // free again
});

await test("engine determinism: same seed + same choices = identical battle", () => {
  const mk = () => { const sp = species.find(s => s.id === "emberpup"), en = species.find(s => s.id === "pebbleroo"), m = { id: "x", level: 5, stage: 1, gene_vigor: 10, gene_might: 20, gene_guard: 5, gene_swift: 25 };
    return newBattle("seed-1", [makeUnit(sp, m, abilities)], [makeUnit(en, { ...m, id: "y" }, abilities)]); };
  const a = mk(), b = mk(); while (!a.over) { step(a, "attack"); step(b, "attack"); } assert.deepEqual(a, b);
});


await test("battle status effects: stun skips a turn, poison ticks, and shields absorb incoming damage", () => {
  const mk=(id,el,spd,abil=[])=>({id,name:id,el,spd,atk:40,def:10,hp:100,maxhp:100,abil,cd:{},shield:0,burn:0,statuses:{poison:0,stun:0,freeze:0,defDown:0,atkUp:0,defUp:0}});
  const p=mk("p","Electric",999,[{id:"shock",en:"Shock",el:"Electric",power:100,cd:0,effect:"stun:100"}]),enemy=mk("e","Nature",1);
  const b=newBattle("status-stun",[p],[enemy]);const log=step(b,"shock");
  assert.ok(log.some(x=>x.status==="stunned"));assert.ok(enemy.hp<100);
  const poisoner=mk("poisoner","Nature",999,[{id:"venom",en:"Venom",el:"Nature",power:80,cd:0,effect:"poison:1_stack"}]);
  const target=mk("target","Fire",1),pb=newBattle("status-poison",[poisoner],[target]);
  const before=target.hp;step(pb,"venom");assert.equal(target.statuses.poison,2);assert.ok(target.hp<before);
  const shield=mk("shield","Water",999,[{id:"ward",en:"Ward",el:"Water",power:0,cd:0,effect:"shield_self:20pct_maxhp"}]);
  const attacker=mk("attacker","Fire",1);const sb=newBattle("status-shield",[shield],[attacker]);
  const hp=shield.hp;step(sb,"ward");assert.ok(shield.hp>hp-40);assert.equal(shield.shield,0);
  const teamWard=mk("teamWard","Earth",999,[{id:"team_ward",en:"Team Ward",el:"Earth",power:0,cd:0,effect:"shield_team:10pct_maxhp"}]);
  const ally=mk("ally","Water",1),enemy2=mk("enemy2","Fire",1);
  const tb=newBattle("team-shield",[teamWard,ally],[enemy2]);step(tb,"team_ward");assert.ok(teamWard.hp>60);assert.equal(ally.shield,10);
});
await test("dual-element hybrids receive normal elemental skill attunement from either inherited element",()=>{
  const hybridSpecies={id:"test_hybrid",en:"Test Hybrid",el:"Fire",el2:"Nature",r:"Common",s:[30,20,15,10],ab:["Ember Dash","Leaf Whip"]};
  const genes={id:"hybrid",level:10,stage:1,gene_vigor:15,gene_might:15,gene_guard:15,gene_swift:15};
  const hybrid=makeUnit(hybridSpecies,genes,abilities);
  assert.equal(hybrid.el,"Fire");assert.equal(hybrid.el2,"Nature");
  const mono=makeUnit({...hybridSpecies,id:"test_mono",el2:null,ab:["Leaf Whip"]},{...genes,id:"mono"},abilities);
  const target=()=>({id:"target",name:"Target",el:"Air",spd:1,atk:1,def:20,hp:1000,maxhp:1000,abil:[],cd:{},shield:0,burn:0,statuses:{}});
  const hybridBattle=newBattle("hybrid-attunement",[hybrid],[target()]);
  const monoBattle=newBattle("hybrid-attunement",[mono],[target()]);
  const hybridLog=step(hybridBattle,"leaf_whip").find(x=>x.who==="p");
  const monoLog=step(monoBattle,"leaf_whip").find(x=>x.who==="p");
  assert.ok(hybridLog.dmg>monoLog.dmg,"second-element skill should receive the existing 20% STAB bonus");
  assert.equal(hybridLog.em,monoLog.em,"attunement must not alter elemental matchup");
  assert.equal(hybrid.abil.find(a=>a.id==="leaf_whip").el,"Nature");
});

await test("battle view exposes primary and secondary elements",()=>{
 const projected=view({over:false,winner:null,turn:0,player:[{name:"Hybrid",hp:80,maxhp:100,level:4,el:"Fire",el2:"Nature",abil:[],statuses:{},shield:0}],enemy:[{name:"Rival",hp:70,maxhp:90,level:3,el:"Water",el2:null,statuses:{},shield:0}],pi:0,ei:0,synergy:null});
 assert.equal(projected.player[0].el2,"Nature");assert.equal(projected.enemy[0].el2,null);
});

await test("team synergy scales with distinct elements and remains deterministic",()=>{
  const mk=(id,el)=>({id,name:id,el,spd:10,atk:100,def:100,hp:100,maxhp:100,abil:[],cd:{},shield:0,statuses:{}});
  const two=[mk("a","Fire"),mk("b","Water")],three=[mk("a","Fire"),mk("b","Water"),mk("c","Nature")];
  assert.deepEqual(teamSynergy(two),{tier:"balanced",elements:["Fire","Water"],attackBonus:0.04,defenseBonus:0.02});
  const battle=newBattle("synergy",three,[mk("x","Earth")]);
  assert.equal(battle.synergy.tier,"prismatic");assert.equal(battle.player[0].atk,107);assert.equal(battle.player[0].def,105);
});
await test("battle history returns only the authenticated player's latest battles",async()=>{
 const {db,g}=await fresh();const {userId}=await g.createUser({telegramId:9901,name:"History"},T0);
 await g.hatch(userId,{eggId:(await g.state(userId,T0)).eggs[0].id,key:k()},T0);
 const monster=(await g.state(userId,T0)).monsters[0];const battle=await g.startBattle(userId,{team:[monster.id],key:k()},T0);
 const row=await db.prepare("SELECT state FROM battles WHERE id=?").bind(battle.battleId).first();
 const state=JSON.parse(row.state);state.player[0].spd=999;state.enemy[0].hp=1;state.enemy[0].maxhp=1;
 await db.prepare("UPDATE battles SET state=? WHERE id=?").bind(JSON.stringify(state),battle.battleId).run();
 await g.battleAct(userId,{battleId:battle.battleId,action:"attack",key:k()},T0+1);
 const history=await g.battleHistory(userId);assert.equal(history.battles.length,1);
 assert.equal(history.battles[0].id,battle.battleId);assert.equal(history.battles[0].winner,"player");
 assert.equal(history.battles[0].player[0].name,species.find(x=>x.id===monster.species_id).en);
 const other=(await g.createUser({telegramId:9902,name:"Other"},T0)).userId;
 assert.equal((await g.battleHistory(other)).battles.length,0);
});

await test("arena: requires Arena building, costs gold not wild energy, and pays arena medal rewards", async () => {
  const { db, g } = await fresh(); const { userId } = await g.createUser({ telegramId: 91, name: "Arena", element: "Nature" }, T0);
  await g.hatch(userId, { eggId: (await g.state(userId,T0)).eggs[0].id, key:k() }, T0);
  const m=(await g.state(userId,T0)).monsters[0];
  assert.equal(await err(g.startBattle(userId,{team:[m.id],mode:"arena",key:k()},T0)),"building_required");
  await db.prepare("INSERT INTO buildings (user_id,building,level) VALUES (?,'arena',1)").bind(userId).run();
  await db.prepare("UPDATE resources SET amount=5000 WHERE user_id=? AND type='gold'").bind(userId).run();
  const before=(await g.state(userId,T0)).wildEnergy;
  const b=await g.startBattle(userId,{team:[m.id],mode:"arena",key:k()},T0);
  assert.equal((await g.state(userId,T0)).wildEnergy,before);
  assert.equal(await gold(db,userId),5000-50);
  const row=await db.prepare("SELECT state FROM battles WHERE id=?").bind(b.battleId).first(); const state=JSON.parse(row.state);
  state.player[0].spd=999; state.enemy[0].hp=1; state.enemy[0].maxhp=1;
  await db.prepare("UPDATE battles SET state=? WHERE id=?").bind(JSON.stringify(state),b.battleId).run();
  const result=await g.battleAct(userId,{battleId:b.battleId,action:"attack",key:k()},T0+1);
  assert.equal(result.winner,"player"); assert.equal(result.rewards.arena_medal,1);
  assert.equal((await g.state(userId,T0+1)).resources.arena_medal,1);
  const seasonBoard=await g.arenaLeaderboard(userId,T0+1);
  assert.equal(seasonBoard.me.seasonPoints,1);
  assert.equal(seasonBoard.season.key,new Date((T0+1)*1000).toISOString().slice(0,7));
  const nextSeason=await g.arenaLeaderboard(userId,Date.UTC(2027,1,1)/1000+60);
  assert.equal(nextSeason.me.seasonPoints,0);
  assert.equal(nextSeason.me.medals,1);
  assert.equal(nextSeason.seasonTop.length,0);
  assert.deepEqual(nextSeason.previousReward.prize,{gold:3000,medals:10});
  const beforePrize=await gold(db,userId),claimKey=k();
  const prize=await g.claimArenaSeasonReward(userId,{key:claimKey},Date.UTC(2027,1,1)/1000+60);
  assert.deepEqual(prize,{seasonKey:"2027-01",rank:1,gold:3000,medals:10});
  assert.equal(await gold(db,userId),beforePrize+3000);
  assert.equal((await g.state(userId,T0+2)).resources.arena_medal,11);
  assert.equal((await g.claimArenaSeasonReward(userId,{key:claimKey},Date.UTC(2027,1,1)/1000+61)).replayed,true);
  assert.equal(await err(g.claimArenaSeasonReward(userId,{key:k()},Date.UTC(2027,1,1)/1000+62)),"season_reward_claimed");
  assert.equal((await g.arenaLeaderboard(userId,Date.UTC(2027,1,1)/1000+63)).previousReward.claimed,true);
  assert.equal(await gold(db,userId),beforePrize+3000);
});



await test("arena 3v3 requires three monsters, fields three enemies, and awards two medals", async () => {
  const { db, g } = await fresh();
  const { userId } = await g.createUser({ telegramId: 301, name: "Arena Trio" }, T0);
  const starter = (await g.state(userId,T0)).eggs[0];
  await g.hatch(userId,{eggId:starter.id,key:k()},T0);
  const e1=await g.buyEgg(userId,{type:"wild",key:k()},T0);
  const e2=await g.buyEgg(userId,{type:"wild",key:k()},T0);
  await g.hatch(userId,{eggId:e1.eggId,key:k()},T0+1800);
  await g.hatch(userId,{eggId:e2.eggId,key:k()},T0+1800);
  const team=(await g.state(userId,T0+1800)).monsters.map(m=>m.id);
  assert.equal(team.length,3);
  await db.prepare("INSERT INTO buildings (user_id,building,level) VALUES (?,'arena',1)").bind(userId).run();
  const energy=(await g.state(userId,T0+1800)).wildEnergy;
  assert.equal(await err(g.startBattle(userId,{team:team.slice(0,2),mode:"arena_3v3",key:k()},T0+1800)),"full_team_required");
  const battle=await g.startBattle(userId,{team,mode:"arena_3v3",key:k()},T0+1800);
  assert.equal((await g.state(userId,T0+1800)).wildEnergy,energy);
  assert.equal(await gold(db,userId),600-400-50);
  const row=await db.prepare("SELECT mode,state FROM battles WHERE id=?").bind(battle.battleId).first();
  assert.equal(row.mode,"pvp","use the legacy D1-compatible stored mode");
  const state=JSON.parse(row.state);
  assert.equal(state.mode,"arena_3v3","preserve the actual arena mode in the battle state");
  assert.equal(state.player.length,3);assert.equal(state.enemy.length,3);
  state.player.forEach(u=>{u.spd=999;u.hp=9999;u.maxhp=9999});
  state.enemy.forEach(u=>{u.hp=1;u.maxhp=1});
  await db.prepare("UPDATE battles SET state=? WHERE id=?").bind(JSON.stringify(state),battle.battleId).run();
  let result;
  for(let i=0;i<4;i++){result=await g.battleAct(userId,{battleId:battle.battleId,action:"attack",key:k()},T0+1801+i);if(result.over)break;}
  assert.equal(result.winner,"player");
  assert.equal(result.rewards.arena_medal,2);
  assert.equal((await g.state(userId,T0+1805)).resources.arena_medal,2);
  assert.equal((await g.arenaLeaderboard(userId,T0+1805)).me.seasonPoints,2);
  const objectives=await g.objectiveBoard(userId,T0+1805);
  assert.equal(objectives.daily.find(x=>x.id==="battle_1").progress,1);
  assert.equal(objectives.weekly.find(x=>x.id==="arena_3").progress,1);
  assert.equal(objectives.achievements.find(x=>x.id==="arena_10").progress,1);
});

await test("arena leaderboard ranks players by medals and returns the current player's rank", async () => {
  const { db, g } = await fresh();
  const a = (await g.createUser({ telegramId: 201, name: "Bronze" }, T0)).userId;
  const b = (await g.createUser({ telegramId: 202, name: "Champion" }, T0)).userId;
  const c = (await g.createUser({ telegramId: 203, name: "Silver" }, T0)).userId;
  for (const [u, medals] of [[a,2],[b,7],[c,4]]) await db.prepare("INSERT INTO resources (user_id,type,amount) VALUES (?,'arena_medal',?)").bind(u,medals).run();
  const board = await g.arenaLeaderboard(a);
  assert.deepEqual(board.top.map(x => x.name), ["Champion","Silver","Bronze"]);
  assert.deepEqual(board.top.map(x => x.medals), [7,4,2]);
  assert.deepEqual(board.me, { medals: 2, rank: 3, seasonPoints: 0, seasonRank: 1 });
  const empty = await g.arenaLeaderboard((await g.createUser({ telegramId: 204, name: "New" }, T0)).userId);
  assert.deepEqual(empty.me, { medals: 0, rank: 4, seasonPoints: 0, seasonRank: 1 });
});


await test("arena medal shop atomically exchanges medals and rejects invalid or unaffordable purchases", async () => {
  const { db, g } = await fresh();
  const { userId } = await g.createUser({ telegramId: 401, name: "Shopper" }, T0);
  await db.prepare("INSERT INTO resources (user_id,type,amount) VALUES (?,'arena_medal',10)").bind(userId).run();
  const beforeGold = await gold(db,userId);
  const bought = await g.buyArenaReward(userId,{reward:"gold",key:k()},T0);
  assert.deepEqual(bought,{reward:"gold",amount:500,medalsSpent:3});
  assert.equal(await gold(db,userId),beforeGold+500);
  assert.equal((await g.state(userId,T0)).resources.arena_medal,7);
  const essence = await g.buyArenaReward(userId,{reward:"essence",key:k()},T0+1);
  assert.equal(essence.amount,3);
  assert.equal((await g.state(userId,T0+1)).resources.essence,3);
  assert.equal(await err(g.buyArenaReward(userId,{reward:"unknown",key:k()},T0+2)),"invalid_reward");
  await db.prepare("UPDATE resources SET amount=1 WHERE user_id=? AND type='arena_medal'").bind(userId).run();
  assert.equal(await err(g.buyArenaReward(userId,{reward:"evo_mat",key:k()},T0+3)),"insufficient_resources");
  assert.equal((await g.state(userId,T0+3)).resources.arena_medal,1);
});

for (const r of rows) console.log(r[0], "-", r[1], r[2] ? "\n   " + r[2] : "");
const bad = rows.filter(r => r[0] === "FAIL").length; console.log(`\n${rows.length - bad}/${rows.length} passed`); process.exit(bad ? 1 : 0);
