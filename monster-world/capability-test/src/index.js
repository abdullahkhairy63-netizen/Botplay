// MONSTER WORLD · Phase 2 platform capability test (Cloudflare Workers + D1)
// Purpose: PROVE (not assume) that the platform can do what the game needs:
//   1. Telegram initData HMAC validation        2. Atomic conditional writes (no negative balance)
//   3. Idempotency (retries never double-charge) 4. Concurrency safety (50 parallel spends)
//   5. Cron trigger works                        6. Latency of a typical write batch
// Everything here is a TEST harness. It touches only test_* tables.

const enc = new TextEncoder();
const json = (o, s = 200) => new Response(JSON.stringify(o, null, 2), { status: s, headers: { "content-type": "application/json" } });
const now = () => Math.floor(Date.now() / 1000);

async function hmac(keyBytes, msg) {
  const k = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");
function safeEqual(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

// Official Telegram Mini App validation: secret = HMAC_SHA256("WebAppData", botToken)
export async function validateInitData(initData, botToken, maxAgeSec = 3600) {
  const p = new URLSearchParams(initData);
  const hash = p.get("hash");
  if (!hash) return { ok: false, reason: "no_hash" };
  p.delete("hash");
  const dcs = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = await hmac(enc.encode("WebAppData"), botToken);
  const computed = hex(await hmac(secret, dcs));
  if (!safeEqual(computed, hash)) return { ok: false, reason: "bad_hash" };
  const age = now() - Number(p.get("auth_date") || 0);
  if (!(age >= 0 && age <= maxAgeSec)) return { ok: false, reason: "stale_auth_date" };
  const user = JSON.parse(p.get("user") || "null");
  return user ? { ok: true, user } : { ok: false, reason: "no_user" };
}

// One atomic operation = ONE D1 batch (implicit transaction).
// The CHECK(gold >= 0) constraint makes an over-spend abort the WHOLE batch (idempotency row included).
async function spend(env, userId, amount, key) {
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO test_idem (key, created_at) VALUES (?, ?)").bind(key, now()),
      env.DB.prepare("UPDATE test_wallet SET gold = gold - ? WHERE user_id = ?").bind(amount, userId),
      env.DB.prepare("INSERT INTO test_ledger (user_id, delta, reason, created_at) SELECT ?, ?, 'spend', ? WHERE EXISTS (SELECT 1 FROM test_wallet WHERE user_id = ?)")
        .bind(userId, -amount, now(), userId),
    ]);
    return "ok";
  } catch (e) {
    const m = String(e && e.message);
    if (m.includes("UNIQUE")) return "replayed";            // same key seen before: safe no-op
    if (m.includes("CHECK")) return "insufficient";         // would go negative: rolled back
    return "error: " + m;
  }
}

async function runRace(env) {
  const user = "race_" + now();
  await env.DB.prepare("INSERT INTO test_wallet (user_id, gold) VALUES (?, 100)").bind(user).run();
  const t0 = Date.now();
  // 50 parallel spends of 10 gold from a 100 gold wallet -> exactly 10 may succeed
  const results = await Promise.all(Array.from({ length: 50 }, (_, i) => spend(env, user, 10, `${user}:${i}`)));
  const raceMs = Date.now() - t0;
  const w = await env.DB.prepare("SELECT gold FROM test_wallet WHERE user_id = ?").bind(user).first();
  const ledger = await env.DB.prepare("SELECT COUNT(*) c, COALESCE(SUM(delta),0) s FROM test_ledger WHERE user_id = ?").bind(user).first();
  const ok = results.filter((r) => r === "ok").length;
  const insufficient = results.filter((r) => r === "insufficient").length;
  const errors = results.filter((r) => r.startsWith("error"));

  // Replay test: the same idempotency key sent 20 times must charge once
  const user2 = "idem_" + now();
  await env.DB.prepare("INSERT INTO test_wallet (user_id, gold) VALUES (?, 100)").bind(user2).run();
  const replays = await Promise.all(Array.from({ length: 20 }, () => spend(env, user2, 10, `${user2}:same`)));
  const w2 = await env.DB.prepare("SELECT gold FROM test_wallet WHERE user_id = ?").bind(user2).first();

  return {
    race: { successes: ok, insufficient, errors, finalGold: w.gold, ledgerRows: ledger.c, ledgerSum: ledger.s, ms: raceMs,
      PASS: ok === 10 && w.gold === 0 && ledger.c === 10 && ledger.s === -100 && errors.length === 0 },
    idempotency: { okCount: replays.filter((r) => r === "ok").length, replayed: replays.filter((r) => r === "replayed").length, finalGold: w2.gold,
      PASS: replays.filter((r) => r === "ok").length === 1 && w2.gold === 90 },
  };
}

async function latency(env) {
  const user = "lat_" + now();
  await env.DB.prepare("INSERT INTO test_wallet (user_id, gold) VALUES (?, 1000000)").bind(user).run();
  const times = [];
  for (let i = 0; i < 20; i++) { const t = Date.now(); await spend(env, user, 1, `${user}:${i}`); times.push(Date.now() - t); }
  times.sort((a, b) => a - b);
  return { samples: times.length, medianMs: times[10], p95Ms: times[18], maxMs: times[19] };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/health") return json({ ok: true, time: now() });

    // all test routes require a secret so nobody else can hammer your free quota
    if (req.headers.get("x-test-key") !== env.TEST_KEY) return json({ error: "forbidden" }, 403);

    if (url.pathname === "/auth" && req.method === "POST") {
      const { initData } = await req.json();
      return json(await validateInitData(initData, env.BOT_TOKEN));
    }
    if (url.pathname === "/auth-selftest") {
      // builds a correctly signed fake initData with YOUR bot token, then checks valid / tampered / stale
      const mk = async (authDate, user) => {
        const params = new URLSearchParams({ auth_date: String(authDate), query_id: "TEST", user: JSON.stringify(user) });
        const dcs = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
        const secret = await hmac(enc.encode("WebAppData"), env.BOT_TOKEN);
        params.set("hash", hex(await hmac(secret, dcs)));
        return params.toString();
      };
      const good = await mk(now(), { id: 1, first_name: "T" });
      const tampered = good.replace("%22id%22%3A1", "%22id%22%3A2");
      const stale = await mk(now() - 86400, { id: 1, first_name: "T" });
      const r = { valid: await validateInitData(good, env.BOT_TOKEN), tampered: await validateInitData(tampered, env.BOT_TOKEN), stale: await validateInitData(stale, env.BOT_TOKEN) };
      r.PASS = r.valid.ok === true && r.tampered.ok === false && r.stale.ok === false;
      return json(r);
    }
    if (url.pathname === "/race") return json(await runRace(env));
    if (url.pathname === "/latency") return json(await latency(env));
    if (url.pathname === "/cron-status") {
      const row = await env.DB.prepare("SELECT COUNT(*) c, MAX(ran_at) last FROM test_cron").first();
      return json({ runs: row.c, lastRunAt: row.last, PASS: row.c > 0 });
    }
    return json({ routes: ["/health", "/auth-selftest", "/auth (POST)", "/race", "/latency", "/cron-status"] });
  },

  // Cron Trigger proof (see wrangler.toml: runs every minute)
  async scheduled(_event, env) {
    await env.DB.prepare("INSERT INTO test_cron (ran_at) VALUES (?)").bind(now()).run();
    await env.DB.prepare("DELETE FROM test_cron WHERE ran_at < ?").bind(now() - 3600).run();
  },
};
