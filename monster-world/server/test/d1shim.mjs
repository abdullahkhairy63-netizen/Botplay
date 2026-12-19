// Minimal D1-compatible wrapper over node:sqlite so the SAME service code can be tested locally.
import { DatabaseSync } from "node:sqlite";
export function d1Shim(path = ":memory:") {
  const d = new DatabaseSync(path); d.exec("PRAGMA foreign_keys = ON");
  const mk = (sql, args = []) => ({
    bind: (...a) => mk(sql, a),
    _run: () => d.prepare(sql).run(...args),
    async run() { return this._run(); },
    async first() { return d.prepare(sql).get(...args) ?? null; },
    async all() { return { results: d.prepare(sql).all(...args) }; },
  });
  return { exec: s => d.exec(s), close: () => d.close(), hasTables: () => !!d.prepare("SELECT 1 FROM sqlite_master WHERE name='users'").get(), prepare: s => mk(s),
    async batch(list) { d.exec("BEGIN"); try { for (const s of list) s._run(); d.exec("COMMIT"); } catch (e) { d.exec("ROLLBACK"); throw e; } } };
}
