import { describe, it, expect } from 'vitest';
import { handleLeaderboard, cleanInitials, TOP_N } from './leaderboard.js';
import { cacheControlFor } from './index.js';

// In-memory stand-in for Upstash's /pipeline endpoint, covering the four
// sorted-set commands the leaderboard uses.
function fakeUpstash() {
  const sets = new Map();
  const asc = key => [...(sets.get(key) || new Map())].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
  const run = ([cmd, key, ...a]) => {
    const s = sets.get(key) || new Map();
    sets.set(key, s);
    if (cmd === 'ZADD') { s.set(a[1], Number(a[0])); return 1; }
    if (cmd === 'ZRANGE') return asc(key).reverse().slice(+a[0], +a[1] + 1).flatMap(([m, sc]) => [m, String(sc)]);
    if (cmd === 'ZREMRANGEBYRANK') {
      const l = asc(key); const end = +a[1] < 0 ? l.length + +a[1] : +a[1];
      if (end < 0) return 0;  // Redis: a range past the low end removes nothing
      l.slice(+a[0], end + 1).forEach(([m]) => s.delete(m));
      return 0;
    }
    if (cmd === 'ZREVRANK') { const i = asc(key).reverse().findIndex(([m]) => m === a[0]); return i < 0 ? null : i; }
    throw new Error(cmd);
  };
  const fetchImpl = async (url, init) => {
    expect(url).toBe('https://up.example/pipeline');
    expect(init.headers.Authorization).toBe('Bearer tok');
    return new Response(JSON.stringify(JSON.parse(init.body).map(c => ({ result: run(c) }))));
  };
  return { sets, fetchImpl };
}

const env = { UPSTASH_REDIS_REST_URL: 'https://up.example/', UPSTASH_REDIS_REST_TOKEN: 'tok' };
const post = body => new Request('https://x/api/leaderboard', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
const get = mode => new Request(`https://x/api/leaderboard?mode=${mode}`);

describe('leaderboard worker', () => {
  it('503s cleanly when Upstash is not configured', async () => {
    const res = await handleLeaderboard(get('sprint'), {});
    expect(res.status).toBe(503);
  });

  it('accepts the old Vercel KV_REST_API_* names', async () => {
    const { fetchImpl } = fakeUpstash();
    const res = await handleLeaderboard(get('sprint'), { KV_REST_API_URL: 'https://up.example', KV_REST_API_TOKEN: 'tok' }, fetchImpl);
    expect(await res.json()).toEqual({ entries: [] });
  });

  it('posts, ranks and reads back highest first', async () => {
    const { fetchImpl } = fakeUpstash();
    const ts = Date.now() - 1000;
    expect(await (await handleLeaderboard(post({ mode: 'sprint', initials: 'ab', score: 10, ts }), env, fetchImpl)).json()).toEqual({ rank: 1, onBoard: true });
    expect(await (await handleLeaderboard(post({ mode: 'sprint', initials: 'xyz', score: 30, ts }), env, fetchImpl)).json()).toEqual({ rank: 1, onBoard: true });
    const { entries } = await (await handleLeaderboard(get('SPRINT'), env, fetchImpl)).json();
    expect(entries).toEqual([{ initials: 'XYZ', score: 30, ts }, { initials: 'ABA', score: 10, ts }]);
  });

  it('trims each board to the top 100', async () => {
    const { sets, fetchImpl } = fakeUpstash();
    for (let i = 1; i <= TOP_N + 5; i++) await handleLeaderboard(post({ mode: 'strict', initials: 'AAA', score: Math.min(i, 200) }), env, fetchImpl);
    expect(sets.get('lb:strict').size).toBe(TOP_N);
    const low = await (await handleLeaderboard(post({ mode: 'strict', initials: 'LOW', score: 1 }), env, fetchImpl)).json();
    expect(low).toEqual({ rank: null, onBoard: false });
  });

  it('rejects bad input', async () => {
    const { fetchImpl } = fakeUpstash();
    const err = async req => (await (await handleLeaderboard(req, env, fetchImpl)).json()).error;
    expect(await err(get('daily'))).toBe('invalid-mode');
    expect(await err(post('not json'))).toBe('invalid-json');
    expect(await err(post({ mode: 'sprint', score: 201 }))).toBe('invalid-score');
    expect(await err(post({ mode: 'sprint', score: 2.5 }))).toBe('invalid-score');
    expect(await err(new Request('https://x/api/leaderboard', { method: 'DELETE' }))).toBe('method-not-allowed');
  });

  it('answers CORS preflight', async () => {
    const res = await handleLeaderboard(new Request('https://x/api/leaderboard', { method: 'OPTIONS' }), env);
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
