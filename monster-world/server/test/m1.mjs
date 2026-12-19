// Milestone 1: seed, DB init, auth, rate limits, audit/security logs, persistence
import { readFileSync, rmSync } from "node:fs"; import assert from "node:assert/strict";
import { d1Shim } from "./d1shim.mjs"; import { fresh, schemaSql, T0, k, runner } from "./util.mjs"; import worker from "../src/worker.js";
const { test, done } = runner(), seedSql = readFileSync(new URL("../../db/seed.sql", import.meta.url), "utf8");
const mkEnv = () => { const db = d1Shim(); db.exec(schemaSql); db.exec(seedSql); return { DB: db, SESSION_SECRET: "s", BOT_TOKEN: "123:ABC", DEV_AUTH: "0" }; };
const call = async (env, p, o = {}) => { const r = await worker.fetch(new Request("http://x/api/" + p, { method: o.body ? "POST" : "GET", body: o.body && JSON.stringify(o.body), headers: { authorization: o.tok ? "Bearer " + o.tok : "", "idempotency-key": crypto.randomUUID(), "cf-connecting-ip": o.ip || "1.1.1.1" } }), env); return [r.status, await r.json()]; };
const enc = new TextEncoder(), hex = u => [...u].map(b => b.toString(16).padStart(2, "0")).join("");
const hm = async (key, msg) => { const kk = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return new Uint8Array(await crypto.subtle.sign("HMAC", kk, enc.encode(msg))); };
const signed = async (bot, authDate, user) => { const p = new URLSearchParams({ auth_date: String(authDate), query_id: "Q", user: JSON.stringify(user) }); const dcs = [...p.entries()].map(([a, b]) => `${a}=${b}`).sort().join("\n"); p.set("hash", hex(await hm(await hm(enc.encode("WebAppData"), bot), dcs))); return p.toString(); };
const now = () => Math.floor(Date.now() / 1000);

await test("seed.sql on a fresh DB: 40 species (30 base + 10 hybrids), 5 egg types with odds = 100%, 8 crops, building levels, schema loads cleanly", async () => { const env = mkEnv(), q = async s => (await env.DB.prepare(s).first()).c;
  assert.equal(await q("SELECT COUNT(*) c FROM species"), 40); assert.equal(await q("SELECT COUNT(*) c FROM species WHERE is_hybrid = 1"), 10); assert.equal(await q("SELECT COUNT(*) c FROM egg_types"), 5); assert.equal(await q("SELECT COUNT(*) c FROM crops"), 8); assert.equal(await q("SELECT COUNT(*) c FROM building_levels"), 78);
  const sums = (await env.DB.prepare("SELECT egg_type, SUM(chance_bp) s FROM egg_odds GROUP BY egg_type").all()).results; assert.equal(sums.length, 4); for (const r of sums) assert.equal(r.s, 10000, r.egg_type); });

await test("auth: correctly signed initData accepted; stale, wrong-bot, tampered, and missing-hash rejected; dev login off", async () => { const env = mkEnv();
  let [s, j] = await call(env, "auth", { body: { initData: await signed("123:ABC", now(), { id: 7, first_name: "Ali" }), element: "Water" } }); assert.equal(s, 200); assert.ok(j.token);
  assert.equal((await call(env, "auth", { body: { initData: await signed("123:ABC", now() - 7200, { id: 7, first_name: "Ali" }) } }))[0], 401);
  assert.equal((await call(env, "auth", { body: { initData: await signed("999:XYZ", now(), { id: 7, first_name: "Ali" }) } }))[0], 401);
  const good = await signed("123:ABC", now(), { id: 7, first_name: "Ali" }); assert.equal((await call(env, "auth", { body: { initData: good.replace("Ali", "Bob") } }))[0], 401);
  assert.equal((await call(env, "auth", { body: { initData: "auth_date=1&user={}" } }))[0], 401); assert.equal((await call(env, "auth", { body: { dev: { id: 1 } } }))[0], 401); });

await test("persistence: same telegram id returns the same account and progress; token carries across requests", async () => { const env = mkEnv(), init = () => signed("123:ABC", now(), { id: 8, first_name: "P" });
  const [, a] = await call(env, "auth", { body: { initData: await init(), element: "Fire" } }); const [, st] = await call(env, "state", { tok: a.token });
  await call(env, "egg/hatch", { tok: a.token, body: { eggId: st.eggs[0].id } }); const [, b] = await call(env, "auth", { body: { initData: await init() } }); assert.equal(b.existing, true);
  const [, st2] = await call(env, "state", { tok: b.token }); assert.equal(st2.monsters.length, 1); assert.equal(st2.monsters[0].species_id, "emberpup"); });

await test("persistence across restart: data written to a file DB survives closing and reopening", async () => { const f = "/tmp/mw_persist.db"; rmSync(f, { force: true });
  let { db, g } = await fresh(f); const { userId } = await g.createUser({ telegramId: 99, name: "Z", element: "Water" }, T0); await g.hatch(userId, { eggId: (await g.state(userId, T0)).eggs[0].id, key: k() }, T0); db.close();
  ({ db, g } = await fresh(f)); const s = await g.state(userId, T0); assert.equal(s.monsters.length, 1); assert.equal(s.monsters[0].species_id, "bubbleback"); assert.equal(s.resources.gold, 600);
  assert.equal((await g.createUser({ telegramId: 99, name: "Z" }, T0)).existing, true); db.close(); rmSync(f, { force: true }); });

await test("rate limits: eggs 10/min (DB-backed), general writes 40/min, auth 10/min per IP; every limit logs a security event once", async () => { const env = mkEnv();
  const [, a] = await call(env, "auth", { body: { initData: await signed("123:ABC", now(), { id: 9, first_name: "R" }) } }); const tok = a.token, codes = [];
  for (let i = 0; i < 12; i++) codes.push((await call(env, "egg/hatch", { tok, body: { eggId: "nope" } }))[0]); assert.deepEqual(codes.slice(0, 10), Array(10).fill(404)); assert.deepEqual(codes.slice(10), [429, 429]);
  const c2 = []; for (let i = 0; i < 42; i++) c2.push((await call(env, "monster/play", { tok, body: { monsterId: "nope" } }))[0]); assert.equal(c2.filter(x => x === 404).length, 40); assert.equal(c2.filter(x => x === 429).length, 2);
  const c3 = []; for (let i = 0; i < 12; i++) c3.push((await call(env, "auth", { ip: "9.9.9.9", body: { initData: "bad" } }))[0]); assert.equal(c3.filter(x => x === 429).length, 2);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) c FROM security_events WHERE type='rate_limited'").first()).c, 1); assert.ok((await env.DB.prepare("SELECT COUNT(*) c FROM security_events WHERE type IN ('auth_failed','auth_rate_limited')").first()).c >= 2); });

await test("audit log: successful sensitive actions are recorded with user and reference", async () => { const env = mkEnv();
  const [, a] = await call(env, "auth", { body: { initData: await signed("123:ABC", now(), { id: 10, first_name: "A" }) } }); const [, st] = await call(env, "state", { tok: a.token });
  await call(env, "egg/hatch", { tok: a.token, body: { eggId: st.eggs[0].id } }); const r = await env.DB.prepare("SELECT action, ref_id FROM activity_log").first(); assert.equal(r.action, "egg/hatch"); assert.ok(r.ref_id); });

await test("island routes over HTTP: view, plant, buy decor; unauthenticated calls rejected", async () => { const env = mkEnv();
  const [, a] = await call(env, "auth", { body: { initData: await signed("123:ABC", now(), { id: 11, first_name: "I" }) } });
  assert.equal((await call(env, "island"))[0], 401); const [s, v] = await call(env, "island", { tok: a.token }); assert.equal(s, 200); assert.equal(v.placements.length, 4);
  assert.equal((await call(env, "farm/plant", { tok: a.token, body: { slot: 0, crop: "sunberry" } }))[0], 200); assert.equal((await call(env, "farm/plant", { tok: a.token, body: { slot: 0, crop: "sunberry" } }))[1].error, "plot_busy");
  assert.equal((await call(env, "decor/buy", { tok: a.token, body: { item: "oak_tree" } }))[0], 200); });

await test("M3 routes over HTTP: breed odds, breed, evolve, training, build; auth required; bad input rejected", async () => { const env = mkEnv();
  const [, a] = await call(env, "auth", { body: { initData: await signed("123:ABC", now(), { id: 21, first_name: "M" }) } }); const uid = (await env.DB.prepare("SELECT id FROM users WHERE telegram_id=21").first()).id;
  const give = async sp => { const id = crypto.randomUUID(); await env.DB.prepare("INSERT INTO monsters (id,owner_id,species_id,level,stage,friendship,gene_vigor,gene_might,gene_guard,gene_swift,satiety_ts,origin,created_at,collect_ts) VALUES (?,?,?,20,1,100,15,15,15,15,?, 'test',?,?)").bind(id, uid, sp, now(), now(), now()).run(); return id; };
  for (const p of ["breed", "monster/evolve", "training/start", "island/build"]) assert.equal((await call(env, p, { body: {} }))[0], 401, p);
  let [s, j] = await call(env, "breed/odds?a=emberpup&b=sproutle", { tok: a.token }); assert.equal(s, 200); assert.equal(j.odds.reduce((x, y) => x + y.bp, 0), 10000); assert.equal((await call(env, "breed/odds?a=zzz&b=sproutle", { tok: a.token }))[0], 400);
  const m = await give("emberpup"); await env.DB.prepare("INSERT OR REPLACE INTO resources (user_id,type,amount) VALUES (?, 'evo_mat', 50)").bind(uid).run();
  [s, j] = await call(env, "monster/evolve", { tok: a.token, body: { monsterId: m } }); assert.equal(s, 200); assert.equal(j.stage, 2); assert.equal((await call(env, "monster/evolve", { tok: a.token, body: { monsterId: m } }))[1].error, "level_too_low");
  assert.equal((await call(env, "training/start", { tok: a.token, body: { monsterId: m } }))[1].error, "building_required"); assert.equal((await call(env, "island/build", { tok: a.token, body: { building: "mine", x: 6, y: 0 } }))[1].error, "island_level_too_low");
  assert.equal((await call(env, "data"))[1].evolutions.length > 60, true); });
done();
