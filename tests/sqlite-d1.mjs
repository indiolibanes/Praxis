// A small D1 stand-in over node:sqlite for tests. Synthetic data only.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export const migrations = ['0001_initial.sql', '0002_rate_limits.sql', '0003_opportunities.sql', '0004_application_lifecycle.sql', '0005_accounts.sql', '0006_personal_radar.sql', '0007_personal_profiles.sql', '0008_resumes.sql'];

export function d1({ path = ':memory:', initialize = true, schema = migrations } = {}) {
  const sql = new DatabaseSync(path);
  sql.exec('PRAGMA foreign_keys=ON');
  for (const name of initialize ? schema : []) sql.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
  const statement = (text, values = []) => ({
    all: async () => ({ results: sql.prepare(text).all(...values) }),
    first: async () => sql.prepare(text).get(...values) ?? null,
    run: async () => /RETURNING/i.test(text) ? { results: sql.prepare(text).all(...values) } : { meta: { changes: Number(sql.prepare(text).run(...values).changes) } },
    read: /^\s*(SELECT|WITH)/i.test(text),
  });
  return {
    sql,
    prepare(text) { return { ...statement(text), bind: (...values) => statement(text, values) }; },
    async batch(queries) {
      sql.exec('BEGIN');
      try {
        const results = [];
        for (const query of queries) results.push(await (query.read ? query.all() : query.run()));
        sql.exec('COMMIT');
        return results;
      } catch (error) { sql.exec('ROLLBACK'); throw error; }
    },
  };
}
