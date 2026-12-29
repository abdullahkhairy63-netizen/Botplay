// MONSTER WORLD HTTP layer (Cloudflare Worker). Secrets: BOT_TOKEN, SESSION_SECRET. DEV_AUTH="1" only for local testing.
import species from "../../data/species.json" with { type: "json" };
import abilities from "../../data/abilities.json" with { type: "json" };
import crops from "../../data/crops.json" with { type: "json" };
import decorations from "../../data/decorations.json" with { type: "json" };
import buildingLevels from "../../data/building_levels.json" with { type: "json" };
import hybrids from "../../data/hybrids.json" with { type: "json" };
import evolutions from "../../data/evolutions.json" with { type: "json" };
import unlocks from "../../data/building_unlocks.json" with { type: "json" };
import { buildData } from "./data.js";
import { createProgression } from "./progression.js";
import { createGame, GameError } from "./service.js";
import { createIsland } from "./island.js";
import { EGGS } from "./engine.js";
import { generateWorld } from "./procedural.js";
import { createExploration } from "./exploration.js";

const DATA = buildData({ species: species.species, abilities: abilities.abilities, crops: crops.crops, buildingLevels: buildingLevels.building_levels, hybrids, evolutions: evolutions.evolutions, unlocks: unlocks.unlocks, decorations: decorations.decorations });
const enc = new TextEncoder(), now = () => Math.floor(Date.now() / 1000);
const hex = u => [...u].map(b => b.toString(16).padStart(2, "0")).join("");
const eq = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
async function hmac(key, msg) { const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg))); }
export async function validateInitData(initData, botToken, maxAge = 3600) {
  const p = new URLSearchParams(initData), hash = p.get("hash"); if (!hash) return null; p.delete("hash");
  const dcs = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  if (!eq(hex(await hmac(await hmac(enc.encode("WebAppData"), botToken), dcs)), hash)) return null;
  const age = now() - Number(p.get("auth_date") || 0); if (!(age >= 0 && age <= maxAge)) return null;
  try { return JSON.parse(p.get("user")); } catch { return null; }
}
const sign = async (env, m) => hex(await hmac(enc.encode(env.SESSION_SECRET), m));
const mint = async (env, uid) => { const p = `${uid}.${now() + 7 * 86400}`; return `${p}.${await sign(env, p)}`; };
async function who(env, req) { const [u, e, s] = (req.headers.get("authorization") || "").replace("Bearer ", "").split("."); return s && +e > now() && eq(await sign(env, `${u}.${e}`), s) ? u : null; }
const out = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
// Rate limits. Sensitive actions (auth, buy/hatch eggs) are counted in D1 (survives isolates). Everything else is counted in memory per isolate (best effort):
// counting every request in D1 would burn the free-tier write quota.
const mem = new Map();
function memLimit(bucket, max, t) { const w = Math.floor(t / 60), e = mem.get(bucket); if (!e || e[0] !== w) { mem.set(bucket, [w, 1]); if (mem.size > 5000) for (const [k, v] of mem) if (v[0] !== w) mem.delete(k); return true; } return ++e[1] <= max; }
async function dbLimit(env, bucket, max, t) { const r = await env.DB.prepare("INSERT INTO rate_limit_counters (bucket,window_start,count) VALUES (?,?,1) ON CONFLICT(bucket,window_start) DO UPDATE SET count = count + 1 RETURNING count").bind(bucket, Math.floor(t / 60) * 60).first(); return { ok: r.count <= max, first: r.count === max + 1 }; }
const secEvent = (env, user, type, sev, data, t) => env.DB.prepare("INSERT INTO security_events (user_id,type,severity,data,created_at) VALUES (?,?,?,?,?)").bind(user, type, sev, JSON.stringify(data), t).run().catch(() => {});
const SENSITIVE = new Set(["egg/buy", "egg/hatch", "decor/buy", "island/upgrade", "breed", "island/build", "mine/collect", "lab/craft", "market/buy", "arena/shop/buy", "arena/season/claim", "objective/claim", "login/claim", "exploration/start", "exploration/claim"]), AUDIT = new Set([...SENSITIVE, "farm/harvest", "collect", "monster/evolve", "monster/ascend", "training/collect", "exploration/start", "exploration/claim"]);
const STATUS = { full_team_required: 400, rate_limited: 429, builders_busy: 409, already_upgrading: 409, cell_occupied: 409, plot_busy: 409, already_played: 409, unauthorized: 401, not_found: 404, conflict: 409, monster_locked: 409, hatchery_full: 409, not_ready: 409, nothing_ready: 409, season_reward_claimed: 409, no_season_reward: 400, objective_not_complete: 409, objective_already_claimed: 409, login_already_claimed: 409, invalid_objective: 400, expedition_active: 409, expedition_claimed: 409, invalid_expedition_zone: 400, invalid_world: 400, monster_injured: 409, expedition_level_required: 400, monster_hungry: 409 };

export default {
  async fetch(req, env) {
    const url = new URL(req.url); if (!url.pathname.startsWith("/api/")) return env.ASSETS ? env.ASSETS.fetch(req) : new Response("not found", { status: 404 });
    const g = createGame(env.DB, DATA), isl = createIsland(env.DB, DATA), prog = createProgression(env.DB, DATA), exp = createExploration(env.DB, DATA), ip = req.headers.get("cf-connecting-ip") || "local", path = url.pathname.slice(5), t = now();
    try {
      if (path === "data") return out({ species: Object.fromEntries(DATA.species.map(s => [s.id, { en: s.en, ar: s.ar, el: s.el, el2: s.el2, r: s.r, role: s.role, fav: s.fav, hybrid: !!s.hybrid }])), evolutions: DATA.evolutions,
        abilities: Object.fromEntries(abilities.abilities.map(a => [a.id, a.en])), crops: crops.crops, decorations: decorations.decorations, unlocks: DATA.unlocks, buildingLevels: DATA.buildingLevels, eggs: Object.fromEntries(Object.entries(EGGS).filter(([k]) => k !== "starter").map(([k, e]) => [k, { gold: e.gold, gems: e.gems, inc: e.inc, odds: e.odds }])) });
      const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
      if (path === "auth") {
        const l = await dbLimit(env, "auth:" + ip, 10, t); if (!l.ok) { if (l.first) await secEvent(env, null, "auth_rate_limited", 2, { ip }, t); throw new GameError("rate_limited"); }
        let u = env.DEV_AUTH === "1" && env.DEV_KEY && body.devKey === env.DEV_KEY && body.dev ? body.dev : await validateInitData(body.initData || "", env.BOT_TOKEN);
        if (!u) { await secEvent(env, null, "auth_failed", 2, { ip }, t); throw new GameError("unauthorized"); }
        const r = await g.createUser({ telegramId: u.id, name: u.first_name || u.name || "Player", element: body.element }, t);
        return out({ token: await mint(env, r.userId), existing: r.existing });
      }
      const uid = await who(env, req); if (!uid) throw new GameError("unauthorized");
      if (SENSITIVE.has(path)) { const l = await dbLimit(env, "s:" + uid, 10, t); if (!l.ok) { if (l.first) await secEvent(env, uid, "rate_limited", 2, { path }, t); throw new GameError("rate_limited"); } }
      else if (!memLimit((req.method === "POST" ? "w:" : "r:") + uid, req.method === "POST" ? 40 : 120, t)) throw new GameError("rate_limited");
      const key = req.headers.get("idempotency-key");
      const H = {
        "cosmos": () => generateWorld(uid, Number(url.searchParams.get("index") || 0)), "exploration": () => exp.board(uid,t),
        "exploration/start": () => exp.start(uid,{...body,key},t), "exploration/claim": () => exp.claim(uid,{...body,key},t),
        "state": () => g.state(uid, t).then(async st => ({ ...st, pending: await g.pendingIncome(uid, t) })), "island": () => isl.view(uid, t), "training/jobs": async () => ({ jobs: (await env.DB.prepare("SELECT j.id,j.ends_at,j.xp,j.done,m.species_id FROM training_jobs j JOIN monsters m ON m.id=j.monster_id WHERE j.user_id=? ORDER BY j.ends_at DESC LIMIT 20").bind(uid).all()).results }),
        "egg/buy": () => g.buyEgg(uid, { ...body, key }, t), "egg/hatch": () => g.hatch(uid, { ...body, key }, t), "collect": () => g.collectIncome(uid, { key }, t), "feed": () => g.feed(uid, { ...body, key }, t),
        "battle/start": () => g.startBattle(uid, { ...body, key }, t), "battle/act": () => g.battleAct(uid, { ...body, key }, t), "battle/history": () => g.battleHistory(uid),
        "arena/leaderboard": () => g.arenaLeaderboard(uid,t), "objectives": () => g.objectiveBoard(uid,t), "objective/claim": () => g.claimObjective(uid,{...body,key},t),
        "login/status": () => g.loginStatus(uid,t), "login/claim": () => g.claimLogin(uid,{key},t), "arena/shop/buy": () => g.buyArenaReward(uid, { ...body, key }, t), "arena/season/claim": () => g.claimArenaSeasonReward(uid, { ...body, key }, t),
        "farm/plant": () => isl.plant(uid, { ...body, key }, t), "farm/harvest": () => isl.harvest(uid, { key }, t), "island/upgrade": () => isl.upgrade(uid, { ...body, key }, t),
        "decor/buy": () => isl.buyDecor(uid, { ...body, key }, t), "decor/place": () => isl.placeDecor(uid, { ...body, key }, t), "island/move": () => isl.move(uid, { ...body, key }, t),
        "decor/remove": () => isl.removeDecor(uid, { ...body, key }, t), "monster/play": () => isl.play(uid, { ...body, key }, t), "mine/collect": () => isl.collectMine(uid, { key }, t), "lab/craft": () => isl.craftEvoMaterial(uid, { key }, t), "market/buy": () => isl.buyMarketFood(uid, { ...body, key }, t),
        "island/build": () => isl.build(uid, { ...body, key }, t), "breed": () => prog.breed(uid, { ...body, key }, t), "monster/evolve": () => prog.evolve(uid, { ...body, key }, t), "monster/ascend": () => prog.ascend(uid, { ...body, key }, t),
        "training/start": () => prog.startTraining(uid, { ...body, key }, t), "training/collect": () => prog.collectTraining(uid, { ...body, key }, t),
        "breed/odds": async () => { const a = url.searchParams.get("a"), b = url.searchParams.get("b"); if (!DATA.species.some(s => s.id === a) || !DATA.species.some(s => s.id === b)) throw new GameError("invalid"); return { a, b, odds: prog.odds(a, b) }; } };
      if (H[path]) { const res = await H[path](); if (AUDIT.has(path)) await env.DB.prepare("INSERT INTO activity_log (user_id,action,ref_id,created_at) VALUES (?,?,?,?)").bind(uid, path, res.eggId ?? res.monsterId ?? res.jobId ?? res.runId ?? null, t).run(); return out(res); }
      return out({ error: "not_found" }, 404);
    } catch (e) { if (e instanceof GameError) return out({ error: e.code }, STATUS[e.code] ?? 400); console.error(e); return out({ error: "server_error" }, 500); }
  },
};
