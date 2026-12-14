// Test helper: just enough of the D1 binding API (prepare/bind/all/first/run/
// batch), backed by a real in-memory SQLite with every production migration
// applied, so the queries themselves get exercised.
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

// Loaded through require because Vite's resolver drops the node: prefix on
// newer built-ins like sqlite.
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

export function fakeD1() {
  const sqlite = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(f, dir), 'utf8'));
  }
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    all: async () => {
      if (/^\s*(SELECT|WITH)\b/i.test(sql)) return { results: sqlite.prepare(sql).all(...args) };
      const r = sqlite.prepare(sql).run(...args);   // a write in a batch, as D1 reports it
      return { results: [], meta: { changes: Number(r.changes) } };
    },
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    run: async () => { const r = sqlite.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
  });
  return {
    sqlite,
    prepare: sql => stmt(sql),
    batch: async stmts => Promise.all(stmts.map(s => s.all())),
  };
}
