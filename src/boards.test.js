import { describe, it, expect, beforeEach } from 'vitest';
import {
  WORLD, makeCode, cleanCode, makeMember, isMember, cleanName, cleanBoardName,
  worldInitials, cleanKind, rankScore, dailyIdPoints, ordinal, validateSubmit,
} from './boards.js';
import { route } from '../api/boards.js';
import { getDailyNumber } from './core.js';

describe('board codes', () => {
  it('makes 6-char codes that round-trip through cleanCode', () => {
    for (let i = 0; i < 50; i++) {
      const c = makeCode();
      expect(c).toHaveLength(6);
      expect(cleanCode(c)).toBe(c);
    }
  });
  it('accepts what people paste', () => {
    expect(cleanCode(' abc-def ')).toBe('ABCDEF');
    expect(cleanCode('https://globalrecall.app/play?join=k7m2pq')).toBe('K7M2PQ');
    expect(cleanCode('world')).toBe(WORLD);
  });
  it('rejects ambiguous characters and wrong lengths', () => {
    expect(cleanCode('ABCDE0')).toBeNull();   // 0
    expect(cleanCode('ABCDEI')).toBeNull();   // I
    expect(cleanCode('ABCDE')).toBeNull();
    expect(cleanCode('')).toBeNull();
  });
});

describe('member tokens', () => {
  it('are 16 chars, start with a letter, and validate', () => {
    for (let i = 0; i < 50; i++) {
      const m = makeMember();
      expect(isMember(m)).toBe(true);
      expect(m).toMatch(/^[a-z]/);
    }
  });
  it('rejects junk', () => {
    expect(isMember('1234567890123456')).toBe(false);
    expect(isMember('short')).toBe(false);
    expect(isMember(null)).toBe(false);
  });
});

describe('names', () => {
  it('strips markup and control chars and caps length', () => {
    expect(cleanName('  <b>Dad</b>  ')).toBe('bDad/b');
    expect(cleanName('a\u0000b\nc')).toBe('abc');
    expect(cleanName('x'.repeat(40))).toHaveLength(14);
    expect(cleanBoardName('Cheung   family')).toBe('Cheung family');
  });
  it('world board shows initials only', () => {
    expect(worldInitials('Milo C')).toBe('MIL');
    expect(worldInitials('🙂')).toBe('???');
    expect(worldInitials('')).toBe('???');
  });
});

describe('scoring', () => {
  it('ranks by points, then faster time', () => {
    expect(rankScore(901, 60000)).toBeGreaterThan(rankScore(900, 1000));
    expect(rankScore(900, 1000)).toBeGreaterThan(rankScore(900, 2000));
    expect(Number.isSafeInteger(rankScore(1_000_000, 0))).toBe(true);
  });
  it('daily points: countries first, on-sight count second', () => {
    expect(dailyIdPoints(10, 0)).toBeGreaterThan(dailyIdPoints(9, 9));
    expect(dailyIdPoints(9, 8)).toBeGreaterThan(dailyIdPoints(9, 7));
  });
  it('ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 100, 101, 111].map(ordinal))
      .toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '100th', '101st', '111th']);
  });
  it('kinds are short lowercase tags', () => {
    expect(cleanKind('id10')).toBe('id10');
    expect(cleanKind('pin')).toBe('pin');
    expect(cleanKind('ID10')).toBeNull();
    expect(cleanKind('x')).toBeNull();
  });
});

describe('validateSubmit', () => {
  const base = () => ({
    day: 200, kind: 'id10', points: 907, score: 9, total: 10, ms: 95000, name: 'Dad',
    boards: [{ id: 'world', member: makeMember() }],
  });
  it('accepts a good body', () => {
    const v = validateSubmit(base(), 200);
    expect(v.ok).toBe(true);
    expect(v.value.boards[0].id).toBe(WORLD);
  });
  it('accepts yesterday, rejects tomorrow and older', () => {
    expect(validateSubmit({ ...base(), day: 199 }, 200).ok).toBe(true);
    expect(validateSubmit({ ...base(), day: 201 }, 200).error).toBe('invalid-day');
    expect(validateSubmit({ ...base(), day: 198 }, 200).error).toBe('invalid-day');
  });
  it('rejects bad numbers', () => {
    expect(validateSubmit({ ...base(), points: -1 }, 200).ok).toBe(false);
    expect(validateSubmit({ ...base(), points: 1.5 }, 200).ok).toBe(false);
    expect(validateSubmit({ ...base(), score: 11 }, 200).ok).toBe(false);
    expect(validateSubmit({ ...base(), ms: -5 }, 200).ok).toBe(false);
  });
  it('rejects duplicate or malformed boards', () => {
    const m = makeMember();
    expect(validateSubmit({ ...base(), boards: [] }, 200).ok).toBe(false);
    expect(validateSubmit({ ...base(), boards: [{ id: 'world', member: m }, { id: 'world', member: m }] }, 200).ok).toBe(false);
    expect(validateSubmit({ ...base(), boards: [{ id: 'ABCDEF', member: 'nope' }] }, 200).ok).toBe(false);
  });
});

// ── API, against a tiny in-memory stand-in for the Upstash client ──────────
// Only the commands api/boards.js uses, with Upstash's return shapes
// (JSON values deserialized, hmget as an object keyed by field).
function fakeRedis() {
  const kv = new Map(), z = new Map(), h = new Map();
  const des = (v) => { try { return JSON.parse(v); } catch { return v; } };
  const sorted = (k) => [...(z.get(k) || new Map())].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return {
    async set(k, v, o = {}) { if (o.nx && kv.has(k)) return null; kv.set(k, v); return 'OK'; },
    async get(k) { return kv.has(k) ? des(kv.get(k)) : null; },
    async zadd(k, o, { score, member }) {
      if (!z.has(k)) z.set(k, new Map());
      const s = z.get(k);
      if (o.nx && s.has(member)) return 0;
      s.set(member, score); return 1;
    },
    async zcard(k) { return z.has(k) ? z.get(k).size : 0; },
    async zscore(k, m) { return z.has(k) && z.get(k).has(m) ? z.get(k).get(m) : null; },
    async zrevrank(k, m) { const i = sorted(k).findIndex(([mm]) => mm === m); return i < 0 ? null : i; },
    async zrange(k, a, b, o) { return sorted(k).slice(a, b + 1).map(([m]) => m); },
    async hset(k, obj) { if (!h.has(k)) h.set(k, new Map()); for (const [f, v] of Object.entries(obj)) h.get(k).set(f, v); return 1; },
    async hmget(k, ...fs) {
      if (!h.has(k)) return null;
      const out = {}; for (const f of fs) out[f] = h.get(k).has(f) ? des(h.get(k).get(f)) : null;
      return out;
    },
    async expire() { return 1; },
  };
}

describe('api/boards', () => {
  let r;
  const day = getDailyNumber();
  const submit = (member, points, extra = {}) => route(r, 'POST', {}, {
    op: 'submit', day, kind: 'id10', points, score: Math.floor(points / 100), total: 10, ms: 60000,
    name: extra.name || 'P', boards: extra.boards || [{ id: 'world', member }],
  });
  beforeEach(() => { r = fakeRedis(); });

  it('creates a board and reads its name back', async () => {
    const [s, made] = await route(r, 'POST', {}, { op: 'create', name: 'Cheung family' });
    expect(s).toBe(200);
    expect(cleanCode(made.id)).toBe(made.id);
    const [s2, meta] = await route(r, 'GET', { op: 'meta', id: made.id.toLowerCase() });
    expect(s2).toBe(200);
    expect(meta.name).toBe('Cheung family');
  });

  it('404s an unknown board', async () => {
    const [s] = await route(r, 'GET', { op: 'meta', id: 'ABCDEF' });
    expect(s).toBe(404);
  });

  it('one score, ranked separately on each board', async () => {
    const [, fam] = await route(r, 'POST', {}, { op: 'create', name: 'Family' });
    const [, work] = await route(r, 'POST', {}, { op: 'create', name: 'Work' });
    const me = { world: makeMember(), fam: makeMember(), work: makeMember() };
    // Strangers on the world board, coworkers who did better.
    for (let i = 0; i < 5; i++) await submit(makeMember(), 1000);
    for (let i = 0; i < 2; i++) await submit(null, 1000, { boards: [{ id: work.id, member: makeMember() }] });
    await submit(null, 500, { boards: [{ id: fam.id, member: makeMember() }] });

    const [s, out] = await submit(null, 905, { name: 'Egan', boards: [
      { id: 'world', member: me.world }, { id: fam.id, member: me.fam }, { id: work.id, member: me.work },
    ] });
    expect(s).toBe(200);
    const by = Object.fromEntries(out.results.map(x => [x.id, x]));
    expect(by[fam.id]).toMatchObject({ rank: 1, of: 2, name: 'Family' });
    expect(by[work.id]).toMatchObject({ rank: 3, of: 3, name: 'Work' });
    expect(by.world).toMatchObject({ rank: 6, of: 6, name: 'World' });
  });

  it('first score of the day stands; a replay does not overwrite it', async () => {
    const m = makeMember();
    await submit(m, 300);
    await submit(makeMember(), 500);
    const [, again] = await submit(m, 1000);
    expect(again.results[0].rank).toBe(2);
  });

  it('reads a board with my row flagged; world shows initials', async () => {
    const [, fam] = await route(r, 'POST', {}, { op: 'create', name: 'Family' });
    const mine = makeMember();
    await submit(null, 900, { name: 'Milo', boards: [{ id: fam.id, member: makeMember() }, { id: 'world', member: makeMember() }] });
    await submit(null, 800, { name: 'Dad', boards: [{ id: fam.id, member: mine }] });
    const [s, b] = await route(r, 'GET', { op: 'board', id: fam.id, day: String(day), kind: 'id10', me: mine });
    expect(s).toBe(200);
    expect(b.rank).toBe(2);
    expect(b.entries.map(e => [e.name, e.me])).toEqual([['Milo', false], ['Dad', true]]);
    expect(b.entries[0]).toMatchObject({ score: 9, total: 10 });
    const [, w] = await route(r, 'GET', { op: 'board', id: 'world', day: String(day), kind: 'id10' });
    expect(w.entries[0].name).toBe('MIL');
  });

  it('refuses posts to a board that does not exist', async () => {
    const [s, out] = await submit(null, 900, { boards: [{ id: 'ABCDEF', member: makeMember() }] });
    expect(s).toBe(200);
    expect(out.results[0].error).toBe('no-board');
  });

  it('rejects bad input', async () => {
    expect((await route(r, 'POST', {}, { op: 'create', name: '   ' }))[0]).toBe(400);
    expect((await route(r, 'POST', {}, '{nope'))[0]).toBe(400);
    expect((await route(r, 'GET', { op: 'board', id: 'world', day: 'x', kind: 'id10' }))[0]).toBe(400);
    expect((await route(r, 'PUT', {}, {}))[0]).toBe(405);
  });
});
