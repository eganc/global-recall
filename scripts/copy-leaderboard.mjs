// Prints SQL that copies a live global leaderboard into the D1 `scores` table.
//
//   node scripts/copy-leaderboard.mjs <origin> > /tmp/board.sql
//   npx wrangler d1 execute global-recall --remote --file /tmp/board.sql
//
// Reads the public GET /api/leaderboard for each mode at <origin> (written for
// the move off the Vercel/Upstash board), so it needs no credentials. Safe to run more than once: a row that's already there, by
// {mode, initials, score, ts}, is skipped, and each board is trimmed back to
// 100 afterwards. Rows go in best-first so ties keep their old order.

if (!process.argv[2]) { console.error('usage: node scripts/copy-leaderboard.mjs <origin>'); process.exit(1); }
const origin = process.argv[2].replace(/\/+$/, '');
const MODES = ['sprint', 'strict'];
const TOP_N = 100;

const q = s => `'${String(s).replace(/'/g, "''")}'`;
const lines = [];

for (const mode of MODES) {
  const res = await fetch(`${origin}/api/leaderboard?mode=${mode}`);
  if (!res.ok) throw new Error(`${mode}: HTTP ${res.status}`);
  const { entries } = await res.json();
  for (const e of entries) {
    const initials = String(e.initials || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3).padEnd(3, 'A');
    const score = Number(e.score), ts = Number(e.ts);
    if (!Number.isInteger(score) || !Number.isFinite(ts)) continue;
    lines.push(
      `INSERT INTO scores (mode, initials, score, ts) SELECT ${q(mode)}, ${q(initials)}, ${score}, ${Math.floor(ts)} ` +
      `WHERE NOT EXISTS (SELECT 1 FROM scores WHERE mode = ${q(mode)} AND initials = ${q(initials)} AND score = ${score} AND ts = ${Math.floor(ts)});`
    );
  }
  lines.push(
    `DELETE FROM scores WHERE mode = ${q(mode)} AND id NOT IN ` +
    `(SELECT id FROM scores WHERE mode = ${q(mode)} ORDER BY score DESC, id ASC LIMIT ${TOP_N});`
  );
  console.error(`${mode}: ${entries.length} rows from ${origin}`);
}

process.stdout.write(lines.join('\n') + '\n');
