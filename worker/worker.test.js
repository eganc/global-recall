import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { handleLeaderboard, cleanInitials, TOP_N } from './leaderboard.js';
import { cacheControlFor } from './index.js';

// Loaded through require because Vite's resolver drops the node: prefix on
// newer built-ins like sqlite.
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

// Just enough of the D1 binding API (prepare/bind/all/first/batch), backed by
// a real in-memory SQLite with the production migration applied, so the
// queries themselves get exercised.
function fakeD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../migrations/0001_scores.sql', import.meta.url), 'utf8'));
  // D1 takes ?1-style params; node:sqlite wants them as an object keyed by index.
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
  });
  return {
    sqlite,
    prepare: sql => stmt(sql),
    batch: async stmts => Promise.all(stmts.map(s => s.all())),
  };
}

const post = body => new Request('https://x/api/leaderboard', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
const get = mode => new Request(`https://x/api/leaderboard?mode=${mode}`);
const count = (db, mode) => db.sqlite.prepare('SELECT COUNT(*) AS n FROM scores WHERE mode = ?').get(mode).n;

describe('leaderboard worker', () => {
  it('503s cleanly when the database is not bound', async () => {
    expect((await handleLeaderboard(get('sprint'), {})).status).toBe(503);
  });

  it('posts, ranks and reads back highest first', async () => {
    const env = { DB: fakeD1() };
    const ts = Date.now() - 1000;
    expect(await (await handleLeaderboard(post({ mode: 'sprint', initials: 'ab', score: 10, ts }), env)).json()).toEqual({ rank: 1, onBoard: true });
    expect(await (await handleLeaderboard(post({ mode: 'sprint', initials: 'xyz', score: 30, ts }), env)).json()).toEqual({ rank: 1, onBoard: true });
    expect(await (await handleLeaderboard(post({ mode: 'sprint', initials: 'mid', score: 20, ts }), env)).json()).toEqual({ rank: 2, onBoard: true });
    const { entries } = await (await handleLeaderboard(get('SPRINT'), env)).json();
    expect(entries).toEqual([
      { initials: 'XYZ', score: 30, ts }, { initials: 'MID', score: 20, ts }, { initials: 'ABA', score: 10, ts },
    ]);
    expect((await (await handleLeaderboard(get('strict'), env)).json()).entries).toEqual([]);
  });

  it('ranks a tie behind whoever got there first', async () => {
    const env = { DB: fakeD1() };
    await handleLeaderboard(post({ mode: 'strict', initials: 'one', score: 50 }), env);
    expect(await (await handleLeaderboard(post({ mode: 'strict', initials: 'two', score: 50 }), env)).json()).toEqual({ rank: 2, onBoard: true });
    const { entries } = await (await handleLeaderboard(get('strict'), env)).json();
    expect(entries.map(e => e.initials)).toEqual(['ONE', 'TWO']);
  });

  it('trims each board to the top 100, per mode', async () => {
    const env = { DB: fakeD1() };
    for (let i = 1; i <= TOP_N + 5; i++) await handleLeaderboard(post({ mode: 'strict', initials: 'AAA', score: i }), env);
    await handleLeaderboard(post({ mode: 'sprint', initials: 'SPR', score: 1 }), env);
    expect(count(env.DB, 'strict')).toBe(TOP_N);
    expect(count(env.DB, 'sprint')).toBe(1);
    const { entries } = await (await handleLeaderboard(get('strict'), env)).json();
    expect(entries[0].score).toBe(TOP_N + 5);
    expect(entries.at(-1).score).toBe(6);
    // Below the cut: accepted, but not on the board.
    expect(await (await handleLeaderboard(post({ mode: 'strict', initials: 'LOW', score: 1 }), env)).json()).toEqual({ rank: null, onBoard: false });
    expect(count(env.DB, 'strict')).toBe(TOP_N);
  });

  it('rejects bad input', async () => {
    const env = { DB: fakeD1() };
    const err = async req => (await (await handleLeaderboard(req, env)).json()).error;
    expect(await err(get('daily'))).toBe('invalid-mode');
    expect(await err(post('not json'))).toBe('invalid-json');
    expect(await err(post({ mode: 'sprint', score: 201 }))).toBe('invalid-score');
    expect(await err(post({ mode: 'sprint', score: 2.5 }))).toBe('invalid-score');
    expect(await err(new Request('https://x/api/leaderboard', { method: 'DELETE' }))).toBe('method-not-allowed');
    expect(count(env.DB, 'sprint')).toBe(0);
  });

  it('falls back to server time for a bogus client ts', async () => {
    const env = { DB: fakeD1() };
    const before = Date.now();
    await handleLeaderboard(post({ mode: 'sprint', initials: 'abc', score: 5, ts: 42 }), env);
    const { entries } = await (await handleLeaderboard(get('sprint'), env)).json();
    expect(entries[0].ts).toBeGreaterThanOrEqual(before);
  });

  it('answers CORS preflight', async () => {
    const res = await handleLeaderboard(new Request('https://x/api/leaderboard', { method: 'OPTIONS' }), {});
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('cleans initials the same way the client does', () => {
    expect(cleanInitials('a1b')).toBe('ABA');
    expect(cleanInitials('')).toBe('AAA');
    expect(cleanInitials('qwerty')).toBe('QWE');
  });
});

describe('cache headers', () => {
  it('matches the old vercel.json rules', () => {
    for (const p of ['/', '/index.html', '/play', '/play.html', '/sw.js']) expect(cacheControlFor(p)).toMatch(/no-store/);
    expect(cacheControlFor('/manifest.json')).toBe('no-cache');
    expect(cacheControlFor('/icons/icon-192.png')).toBe('public, max-age=86400');
    expect(cacheControlFor('/privacy.html')).toBeNull();
  });
});
