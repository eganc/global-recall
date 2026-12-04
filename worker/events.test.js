import { describe, it, expect, beforeEach } from 'vitest';
import { handleEvent, validateEvent } from './events.js';
import { fakeD1 } from './test-d1.js';
import { getDailyNumber } from '../src/core.js';

let env;
const post = async (body) => {
  const res = await handleEvent(new Request('https://x/api/event', {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  }), env);
  return res.status;
};
const rows = () => env.DB.sqlite.prepare('SELECT * FROM events ORDER BY rowid').all();

describe('events worker', () => {
  beforeEach(() => { env = { DB: fakeD1() }; });

  it('503s cleanly when the database is not bound', async () => {
    const res = await handleEvent(new Request('https://x/api/event', { method: 'POST', body: '{}' }), {});
    expect(res.status).toBe(503);
  });

  it('is write-only', async () => {
    expect((await handleEvent(new Request('https://x/api/event'), env)).status).toBe(405);
  });

  it('stores each kind of event with the server-side day', async () => {
    expect(await post({ name: 'open', tag: 'daily', streak: 3, gap: 1 })).toBe(204);
    expect(await post({ name: 'start', mode: 'daily' })).toBe(204);
    expect(await post({ name: 'finish', mode: 'daily', score: 8, total: 10, streak: 4 })).toBe(204);
    expect(await post({ name: 'share', mode: 'daily', tag: 'text' })).toBe(204);
    const r = rows();
    expect(r.map(x => x.name)).toEqual(['open', 'start', 'finish', 'share']);
    expect(r.every(x => x.day === getDailyNumber())).toBe(true);
    expect(r[0]).toMatchObject({ tag: 'daily', streak: 3, gap: 1, mode: null });
    expect(r[2]).toMatchObject({ score: 8, total: 10, streak: 4 });
  });

  it('stores nothing that identifies the player', async () => {
    await post({ name: 'open', member: 'abc', ip: '1.2.3.4', initials: 'EGC' });
    const cols = env.DB.sqlite.prepare('PRAGMA table_info(events)').all().map(c => c.name);
    expect(cols).toEqual(['ts', 'day', 'name', 'mode', 'tag', 'score', 'total', 'streak', 'gap']);
  });

  it('rejects bad shapes', async () => {
    expect(await post('not json')).toBe(400);
    expect(await post({ name: 'hack' })).toBe(400);
    expect(await post({ name: 'start', mode: 'chess' })).toBe(400);
    expect(await post({ name: 'open', tag: '<script>' })).toBe(400);
    expect(await post({ name: 'open', tag: 'x'.repeat(25) })).toBe(400);
    expect(await post({ name: 'finish', score: 11, total: 10 })).toBe(400);
    expect(await post({ name: 'open', gap: -1 })).toBe(400);
    expect(await post({ name: 'open', streak: 1.5 })).toBe(400);
    expect(rows()).toEqual([]);
  });

  it('validateEvent fills missing fields with null and drops extras', () => {
    expect(validateEvent({ name: 'start', mode: 'pin', extra: 1 })).toEqual({
      ok: true, row: { name: 'start', mode: 'pin', tag: null, score: null, total: null, streak: null, gap: null },
    });
  });
});
