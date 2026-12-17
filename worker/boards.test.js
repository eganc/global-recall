import { describe, it, expect, beforeEach } from 'vitest';
import { handleBoards } from './boards.js';
import { fakeD1 } from './test-d1.js';
import { makeMember, cleanCode, handleFor } from '../src/boards.js';
import { packIdentity, formatTransferCode } from '../src/devices.js';
import { getDailyNumber } from '../src/core.js';

const day = getDailyNumber();
let env;
let country = 'CA';
const call = async (method, arg) => {
  const req = method === 'GET'
    ? new Request(`https://x/api/boards?${new URLSearchParams(arg)}`)
    : new Request('https://x/api/boards', { method, body: typeof arg === 'string' ? arg : JSON.stringify(arg) });
  if (method === 'POST') Object.defineProperty(req, 'cf', { value: { country } });
  const res = await handleBoards(req, env);
  return [res.status, res.status === 204 ? null : await res.json()];
};
const create = async (name) => (await call('POST', { op: 'create', name }))[1];
const submit = (points, { name = 'P', boards, d = day, ms = 60000 } = {}) => call('POST', {
  op: 'submit', day: d, kind: 'id10', points, score: Math.floor(points / 100), total: 10, ms, name,
  boards: boards || [{ id: 'world', member: makeMember() }],
});

describe('boards worker', () => {
  beforeEach(() => { env = { DB: fakeD1() }; country = 'CA'; });

  it('503s cleanly when the database is not bound', async () => {
    const res = await handleBoards(new Request('https://x/api/boards?op=meta&id=world'), {});
    expect(res.status).toBe(503);
  });

  it('creates a board and reads its name back', async () => {
    const made = await create('Cheung family');
    expect(cleanCode(made.id)).toBe(made.id);
    expect(await call('GET', { op: 'meta', id: made.id.toLowerCase() })).toEqual([200, { id: made.id, name: 'Cheung family' }]);
    expect((await call('GET', { op: 'meta', id: 'ABCDEF' }))[0]).toBe(404);
  });

  it('one score, ranked separately on each board', async () => {
    const fam = await create('Family'), work = await create('Work');
    for (let i = 0; i < 5; i++) await submit(1000);
    for (let i = 0; i < 2; i++) await submit(1000, { boards: [{ id: work.id, member: makeMember() }] });
    await submit(500, { boards: [{ id: fam.id, member: makeMember() }] });

    const [s, out] = await submit(905, { name: 'Egan', boards: [
      { id: 'world', member: makeMember() }, { id: fam.id, member: makeMember() }, { id: work.id, member: makeMember() },
    ] });
    expect(s).toBe(200);
    const by = Object.fromEntries(out.results.map(x => [x.id, x]));
    expect(by[fam.id]).toEqual({ id: fam.id, name: 'Family', rank: 1, of: 2 });
    expect(by[work.id]).toEqual({ id: work.id, name: 'Work', rank: 3, of: 3 });
    expect(by.world).toEqual({ id: 'world', name: 'World', rank: 6, of: 6 });
  });

  it('ties go to the faster time, then to whoever posted first', async () => {
    const a = makeMember(), b = makeMember(), c = makeMember();
    await submit(900, { ms: 50000, boards: [{ id: 'world', member: a }] });
    await submit(900, { ms: 40000, boards: [{ id: 'world', member: b }] });
    const [, out] = await submit(900, { ms: 50000, boards: [{ id: 'world', member: c }] });
    expect(out.results[0].rank).toBe(3);
    const [, w] = await call('GET', { op: 'board', id: 'world', day, kind: 'id10', me: a });
    expect(w.rank).toBe(2);
  });

  it('first score of the day stands; a replay does not overwrite it', async () => {
    const m = makeMember();
    await submit(300, { boards: [{ id: 'world', member: m }] });
    await submit(500);
    const [, again] = await submit(1000, { boards: [{ id: 'world', member: m }] });
    expect(again.results[0]).toMatchObject({ rank: 2, of: 2 });
  });

  it('keeps days and kinds apart', async () => {
    await submit(1000, { d: day - 1 });
    const [, out] = await submit(100);
    expect(out.results[0]).toMatchObject({ rank: 1, of: 1 });
  });

  it('reads a board with my row flagged; world shows the same name', async () => {
    const fam = await create('Family');
    const mine = makeMember();
    await submit(900, { name: 'Milo', boards: [{ id: fam.id, member: makeMember() }, { id: 'world', member: makeMember() }] });
    await submit(800, { name: 'Dad', boards: [{ id: fam.id, member: mine }] });
    const [s, b] = await call('GET', { op: 'board', id: fam.id, day, kind: 'id10', me: mine });
    expect(s).toBe(200);
    expect(b).toMatchObject({ name: 'Family', of: 2, rank: 2 });
    expect(b.entries.map(e => [e.rank, e.name, e.score, e.total, e.me])).toEqual([[1, 'Milo', 9, 10, false], [2, 'Dad', 8, 10, true]]);
    const [, w] = await call('GET', { op: 'board', id: 'world', day, kind: 'id10' });
    expect(w.entries[0]).toMatchObject({ name: 'Milo', country: 'CA' });
    expect(w.rank).toBeNull();
    expect(b.entries[0].country).toBeUndefined();   // flags are a World thing
  });

  it('keeps only the country, and nothing for unknown or Tor', async () => {
    country = 'T1';
    await submit(900, { name: 'Anon' });
    country = 'fr';
    await submit(800, { name: 'Zoe' });
    const [, w] = await call('GET', { op: 'board', id: 'world', day, kind: 'id10' });
    expect(w.entries.map(e => [e.name, e.country])).toEqual([['Anon', undefined], ['Zoe', 'FR']]);
  });

  it('a rude name shows on World as the handle; a hidden one too', async () => {
    const rude = makeMember(), hid = makeMember();
    await submit(900, { name: 'Fuuuck', boards: [{ id: 'world', member: rude }] });
    await submit(800, { name: 'Sneaky', boards: [{ id: 'world', member: hid }] });
    env.DB.sqlite.prepare('INSERT INTO world_hidden VALUES (?, 1)').run(hid);
    const [, w] = await call('GET', { op: 'board', id: 'world', day, kind: 'id10' });
    expect(w.entries.map(e => e.name)).toEqual([handleFor(rude), handleFor(hid)]);
  });

  it('a rename reaches the rows posted before it, on every board', async () => {
    const fam = await create('Family');
    const w = makeMember(), f = makeMember(), other = makeMember();
    await submit(900, { name: '', boards: [{ id: 'world', member: w }] });            // played before picking a name
    await submit(900, { name: 'MCA', boards: [{ id: fam.id, member: f }] });          // then joined a board as MCA
    await submit(800, { name: 'Dad', d: day - 1, boards: [{ id: 'world', member: other }] });
    const [s, out] = await call('POST', { op: 'rename', name: 'MCA', boards: [{ id: 'world', member: w }, { id: fam.id, member: f }] });
    expect([s, out]).toEqual([200, { updated: 1 }]);
    const [, wb] = await call('GET', { op: 'board', id: 'world', day, kind: 'id10' });
    expect(wb.entries[0].name).toBe('MCA');
    expect(env.DB.sqlite.prepare("SELECT name FROM board_scores WHERE member = ?").get(other).name).toBe('Dad');
    expect((await call('POST', { op: 'rename', name: ' ', boards: [{ id: 'world', member: w }] }))[0]).toBe(400);
    expect((await call('POST', { op: 'rename', name: 'X', boards: [{ id: 'world', member: 'nope' }] }))[0]).toBe(400);
  });

  it('refuses posts to a board that does not exist', async () => {
    const [s, out] = await submit(900, { boards: [{ id: 'ABCDEF', member: makeMember() }] });
    expect(s).toBe(200);
    expect(out.results[0]).toEqual({ id: 'ABCDEF', error: 'no-board' });
  });

  it('drops rows older than ten days', async () => {
    env.DB.sqlite.prepare(`INSERT INTO board_scores (board, kind, day, member, name, points, score, total, ms) VALUES ('world','id10',?,'a000000000000000','x',1,0,10,1)`).run(day - 11);
    await submit(100);
    expect(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM board_scores').get().n).toBe(1);
  });

  it('rejects bad input', async () => {
    expect((await call('POST', { op: 'create', name: '   ' }))[0]).toBe(400);
    expect((await call('POST', '{nope'))[0]).toBe(400);
    expect((await call('POST', { op: 'submit', day: day + 2, kind: 'id10', points: 1, score: 0, total: 10, ms: 1, boards: [{ id: 'world', member: makeMember() }] }))[1].error).toBe('invalid-day');
    expect((await call('GET', { op: 'board', id: 'world', day: 'x', kind: 'id10' }))[0]).toBe(400);
    expect((await call('PUT', {}))[0]).toBe(405);
  });

  it('tells a World token which Dailies it posted', async () => {
    const me = makeMember();
    await submit(700, { boards: [{ id: 'world', member: me }] });
    await submit(800, { d: day - 1, boards: [{ id: 'world', member: me }] });
    await submit(900);
    expect(await call('GET', { op: 'mine', me, kind: 'id10' })).toEqual([200, { days: [
      { day: day - 1, points: 800, score: 8, total: 10, ms: 60000 }, { day, points: 700, score: 7, total: 10, ms: 60000 },
    ] }]);
    expect((await call('GET', { op: 'mine', me: 'nope', kind: 'id10' }))[0]).toBe(400);
  });

  it('reads a week: every player on a friend board, only me on World', async () => {
    const fam = await create('Family');
    const me = makeMember(), milo = makeMember(), wme = makeMember();
    const post = (pts, member, d, name, pins) => call('POST', {
      op: 'submit', day: d, kind: 'pin100', points: pts, score: pts, total: 1000, ms: 60000, name,
      boards: [{ id: fam.id, member }, { id: 'world', member: member === me ? wme : makeMember() }], pins,
    });
    await post(300, me, day, 'Egan', [100, 100, 100, 0, 0, 0, 0, 0, 0, 0]);
    await post(500, milo, day, 'Milo', [100, 100, 100, 100, 100, 0, 0, 0, 0, 0]);
    await post(400, milo, day - 1, 'Milo', [40, 40, 40, 40, 40, 40, 40, 40, 40, 40]);
    await post(10, me, day - 1, 'Egan', [1, 2, 3]);   // doesn't add up: kept, without pins

    const [s, w] = await call('GET', { op: 'week', id: fam.id, day, kind: 'pin100', me });
    expect(s).toBe(200);
    expect(w.days).toHaveLength(7);
    expect(w.days[6]).toBe(day);
    expect([...w.players].sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: 'Egan', me: true, days: { [day]: { score: 300, total: 1000, ms: 60000 }, [day - 1]: { score: 10, total: 1000, ms: 60000 } } },
      { name: 'Milo', me: false, days: { [day]: { score: 500, total: 1000, ms: 60000 }, [day - 1]: { score: 400, total: 1000, ms: 60000 } } },
    ].map(p => expect.objectContaining(p)));
    expect(w.count[day]).toEqual({ n: 2, avg: 400 });
    expect(w.pins[day]).toEqual({ n: 2, avg: [100, 100, 100, 50, 50, 0, 0, 0, 0, 0], right: [2, 2, 2, 1, 1, 0, 0, 0, 0, 0] });
    expect(w.pins[day - 1]).toEqual({ n: 1, avg: Array(10).fill(40), right: Array(10).fill(0) });
    expect(JSON.stringify(w)).not.toContain(me);

    // World: the week's leaders, under their World names and flags.
    const [, ww] = await call('GET', { op: 'week', id: 'world', day, kind: 'pin100', me: wme });
    expect(ww.players).toHaveLength(3);
    expect(ww.players.find(p => p.me)).toMatchObject({ name: 'Egan', country: 'CA' });
    expect(ww.count[day].n).toBe(2);
    expect(JSON.stringify(ww)).not.toContain(wme);
  });

  it('World week: top 10 by total, plus each day\'s winner and me', async () => {
    const me = makeMember(), lucky = makeMember();
    const post = (pts, member, d, name) => call('POST', {
      op: 'submit', day: d, kind: 'pin100', points: pts, score: pts, total: 1000, ms: 60000, name,
      boards: [{ id: 'world', member }],
    });
    for (let i = 0; i < 12; i++) {
      const m = makeMember();
      await post(600 + i, m, day - 1, `Steady${i}`);
      await post(600 + i, m, day, `Steady${i}`);
    }
    await post(990, lucky, day - 2, 'Lucky');   // one great day: not top 10 by total, but a day winner
    await post(10, me, day, 'Me');
    const [, w] = await call('GET', { op: 'week', id: 'world', day, kind: 'pin100', me });
    const names = w.players.map(p => p.name);
    expect(names).toHaveLength(12);
    expect(names).toContain('Lucky');
    expect(names).toContain('Me');
    expect(names).not.toContain('Steady0');
    expect(names).not.toContain('Steady1');
  });

  it('keeps a day\'s pin averages from anyone who has not played it', async () => {
    const fam = await create('Family');
    await call('POST', {
      op: 'submit', day, kind: 'pin100', points: 100, score: 100, total: 1000, ms: 1, name: 'A',
      boards: [{ id: fam.id, member: makeMember() }], pins: [100, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    });
    const [, w] = await call('GET', { op: 'week', id: fam.id, day, kind: 'pin100', me: makeMember() });
    expect(w.pins[day]).toBeUndefined();
    expect(w.players).toHaveLength(1);
    expect((await call('GET', { op: 'week', id: fam.id, day: day + 2, kind: 'pin100' }))[0]).toBe(400);
    expect((await call('GET', { op: 'week', id: 'ABCDEF', day, kind: 'pin100' }))[0]).toBe(404);
  });

  it('hands an identity over once, by code', async () => {
    const world = makeMember();
    const bundle = packIdentity({ name: 'Egger', world, list: [] }, {}, day, 20000);
    const [s, made] = await call('POST', { op: 'transfer', bundle });
    expect(s).toBe(200);
    expect(made.code).toHaveLength(8);
    expect(env.DB.sqlite.prepare('SELECT code_hash FROM transfer_codes').get().code_hash).not.toContain(made.code);
    const [s2, got] = await call('POST', { op: 'claim', code: formatTransferCode(made.code).toLowerCase() });
    expect(s2).toBe(200);
    expect(got.bundle.world).toBe(world);
    expect((await call('POST', { op: 'claim', code: made.code }))[0]).toBe(404);
    expect((await call('POST', { op: 'transfer', bundle: { ...bundle, world: 'x' } }))[0]).toBe(400);
  });

  it('refuses an expired code', async () => {
    const [, made] = await call('POST', { op: 'transfer', bundle: packIdentity({ world: makeMember(), list: [] }, {}, day, 20000) });
    env.DB.sqlite.prepare('UPDATE transfer_codes SET expires_at = 1').run();
    expect((await call('POST', { op: 'claim', code: made.code }))[0]).toBe(404);
  });
});
