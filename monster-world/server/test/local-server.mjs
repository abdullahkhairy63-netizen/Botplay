// Runs the REAL Worker code over HTTP on localhost with the local SQLite shim. Used only to validate scripts/smoke.mjs itself. Not a Cloudflare test.
import http from "node:http"; import { readFileSync } from "node:fs"; import { d1Shim } from "./d1shim.mjs"; import worker from "../src/worker.js";
const db = d1Shim(); db.exec(readFileSync(new URL("../../db/schema.sql", import.meta.url), "utf8")); db.exec(readFileSync(new URL("../../db/seed.sql", import.meta.url), "utf8"));
const env = { DB: db, SESSION_SECRET: "local", BOT_TOKEN: "1:x", DEV_AUTH: "1", DEV_KEY: "localkey" };
http.createServer(async (rq, rs) => { const chunks = []; for await (const c of rq) chunks.push(c); const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const r = await worker.fetch(new Request("http://localhost" + rq.url, { method: rq.method, headers: rq.headers, body: ["GET", "HEAD"].includes(rq.method) ? undefined : body }), env);
  rs.writeHead(r.status, Object.fromEntries(r.headers)); rs.end(Buffer.from(await r.arrayBuffer())); }).listen(8799, () => console.log("listening 8799"));
