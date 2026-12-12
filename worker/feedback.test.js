import { describe, it, expect, beforeEach } from 'vitest';
import { handleFeedback, validateRating } from './feedback.js';
import { fakeD1 } from './test-d1.js';
import { getDailyNumber } from '../src/core.js';

const today = getDailyNumber();
let env;
const post = async (body) => {
  const res = await handleFeedback(new Request('https://x/api/feedback', {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  }), env);
  return res.status;
};
const summary = async () => (await handleFeedback(new Request('https://x/api/feedback'), env)).json();

describe('feedback worker', () => {
  beforeEach(() => { env = { DB: fakeD1() }; });

  it('503s cleanly when the database is not bound', async () => {
    const res = await handleFeedback(new Request('https://x/api/feedback'), {});
    expect(res.status).toBe(503);
  });

  it('stores ratings and sums them per day, newest first', async () => {
    expect(await post({ day: today, rating: 3, score: 674, total: 1000 })).toBe(204);
    expect(await post({ day: today, rating: 3, score: 9, total: 10 })).toBe(204);
    expect(await post({ day: today, rating: 3, score: 10, total: 10 })).toBe(204);
    expect(await post({ day: today, rating: 1, score: 2, total: 10 })).toBe(204);
    expect(await post({ day: today - 1, rating: 2, score: 5, total: 10 })).toBe(204);
    const { days } = await summary();
    expect(days).toEqual([
      { day: today, down: 1, meh: 0, up: 3, n: 4 },
      { day: today - 1, down: 0, meh: 1, up: 0, n: 1 },
    ]);
  });

  it('stores nothing that identifies the player', async () => {
    await post({ day: today, rating: 2, score: 5, total: 10, name: 'EGAN', member: 'abc' });
    const cols = env.DB.sqlite.prepare('PRAGMA table_info(ratings)').all().map(c => c.name);
    expect(cols).toEqual(['day', 'rating', 'score', 'total', 'ts']);
  });

  it('rejects bad shapes', async () => {
    expect(await post('not json')).toBe(400);
    expect(await post({ day: today, rating: 4, score: 1, total: 10 })).toBe(400);
    expect(await post({ day: today, rating: 0, score: 1, total: 10 })).toBe(400);
    expect(await post({ day: today, rating: 2, score: 1, total: 1001 })).toBe(400);
    expect(await post({ day: today - 2, rating: 3, score: 1, total: 10 })).toBe(400);
    expect(await post({ day: today + 1, rating: 3, score: 1, total: 10 })).toBe(400);
    expect(await post({ day: today, rating: 3, score: 11, total: 10 })).toBe(400);
    expect((await summary()).days).toEqual([]);
  });

  it('validateRating keeps only the four fields', () => {
    expect(validateRating({ day: today, rating: 1, score: 0, total: 10, extra: 1 }, today))
      .toEqual({ ok: true, row: { day: today, rating: 1, score: 0, total: 10 } });
  });
});
