// Minimal D1-compatible wrapper over node:sqlite so the SAME service code can be tested locally.
// Cloudflare D1 accepts SQLite's numbered placeholders (?1, ?2, ...). node:sqlite's
// positional API does not, so normalize them while preserving their original bind indexes.
import { DatabaseSync } from "node:sqlite";

export function d1Shim(path = ":memory:") {
  const d = new DatabaseSync(path);
  d.exec("PRAGMA foreign_keys = ON");

  const mk = (sql, args = []) => {
    const indexes = [];
    let nextAnonymous = 0;
    const normalizedSql = sql.replace(/\?(\d+)?/g, (_match, number) => {
      const index = number ? Number(number) - 1 : nextAnonymous++;
      indexes.push(index);
      return "?";
    });
    const values = () => indexes.map(index => args[index]);
    return {
      bind: (...a) => mk(sql, a),
      _run: () => d.prepare(normalizedSql).run(...values()),
      async run() { return this._run(); },
      async first() { return d.prepare(normalizedSql).get(...values()) ?? null; },
      async all() { return { results: d.prepare(normalizedSql).all(...values()) }; },
    };
  };

  return {
    exec: s => d.exec(s),
    close: () => d.close(),
    hasTables: () => !!d.prepare("SELECT 1 FROM sqlite_master WHERE name='users'").get(),
    prepare: s => mk(s),
    async batch(list) {
      d.exec("BEGIN");
      try {
        for (const statement of list) statement._run();
        d.exec("COMMIT");
      } catch (error) {
        d.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
