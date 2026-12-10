// A small D1 stand-in over node:sqlite for tests. Synthetic data only.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export const migrations = ['0001_initial.sql', '0002_rate_limits.sql', '0003_opportunities.sql', '0004_application_lifecycle.sql', '0005_accounts.sql', '0006_personal_radar.sql', '0007_personal_profiles.sql', '0008_resumes.sql', '0009_radar_regions.sql'];

export function d1(schema = migrations) {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON');
  for (const name of schema) sql.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
  const statement = (text, values = []) => {
    const all = () => ({ results: sql.prepare(text).all(...values) });
    const run = () => /RETURNING/i.test(text) ? all() : { meta: { changes: Number(sql.prepare(text).run(...values).changes) } };
    return {
      all: async () => all(),
      first: async () => sql.prepare(text).get(...values) ?? null,
      run: async () => run(),
      execute: /^\s*(SELECT|WITH)/i.test(text) ? all : run,
    };
  };
  return {
    sql,
    prepare(text) { return { ...statement(text), bind: (...values) => statement(text, values) }; },
    async batch(queries) {
      sql.exec('BEGIN');
      try {
        const results = queries.map(query => query.execute());
        sql.exec('COMMIT');
        return results;
      } catch (error) { sql.exec('ROLLBACK'); throw error; }
    },
  };
}
