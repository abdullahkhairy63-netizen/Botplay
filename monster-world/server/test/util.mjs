import { readFileSync } from "node:fs"; import { d1Shim } from "./d1shim.mjs"; import { createGame } from "../src/service.js"; import { createIsland } from "../src/island.js";
const root = new URL("../../", import.meta.url), J = f => JSON.parse(readFileSync(new URL("data/" + f, root)));
import { buildData } from "../src/data.js"; import { createProgression } from "../src/progression.js";
export const data = buildData({ species: J("species.json").species, abilities: J("abilities.json").abilities, crops: J("crops.json").crops, buildingLevels: J("building_levels.json").building_levels, hybrids: J("hybrids.json"), evolutions: J("evolutions.json").evolutions, unlocks: J("building_unlocks.json").unlocks, decorations: J("decorations.json").decorations });
export const decorations = data.decorations;
export const schemaSql = readFileSync(new URL("db/schema.sql", root), "utf8");
export async function fresh(path) { const db = d1Shim(path); if (!path || !db.hasTables()) db.exec(schemaSql); const g = createGame(db, data); await g.seedData(); return { db, g, i: createIsland(db, { decorations, unlocks: data.unlocks }), p: createProgression(db, data) }; }
export const T0 = 1_800_000_000; let n = 0; export const k = () => "key" + (++n);
export const err = async p => { try { await p; return null; } catch (e) { return e.code ?? e.message; } };
export const gold = async (db, u) => (await db.prepare("SELECT amount FROM resources WHERE user_id=? AND type='gold'").bind(u).first()).amount;
export const setRes = (db, u, type, a) => db.prepare("INSERT INTO resources (user_id,type,amount) VALUES (?,?,?) ON CONFLICT(user_id,type) DO UPDATE SET amount=excluded.amount").bind(u, type, a).run();
export function runner() { const rows = []; return { rows, test: async (name, fn) => { try { await fn(); rows.push(["PASS", name]); } catch (e) { rows.push(["FAIL", name, e.stack.split("\n").slice(0, 4).join(" | ")]); } },
  done() { for (const r of rows) console.log(r[0], "-", r[1], r[2] ? "\n   " + r[2] : ""); const bad = rows.filter(r => r[0] === "FAIL").length; console.log(`\n${rows.length - bad}/${rows.length} passed`); process.exit(bad ? 1 : 0); } }; }
