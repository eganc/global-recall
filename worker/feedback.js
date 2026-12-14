// One-tap Daily rating, as a Cloudflare Worker route (/api/feedback).
//
//   POST { day, rating, score, total }  -> 204
//   GET                                 -> { days: [{ day, down, meh, up, n }] }, newest first
//
// The GET is the read side for us: open /api/feedback and see how the last
// two weeks of Dailies landed. Same privacy posture as the leaderboard: no
// accounts, no IP, user-agent or device id stored. A row is the rating, the
// day and how the player did, nothing else.
//
// Anti-abuse is the same simplest tier: validate shapes and ranges, no rate
// limit. If someone floods it, `DELETE FROM ratings WHERE day = N`.

import { getDailyNumber } from '../src/core.js';
import { dayInWindow } from '../src/boards.js';

const SUMMARY_DAYS = 14;
const MAX_TOTAL = 1000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}

// Any Daily a player somewhere could be on (they run on their own date), plus
// the day before, so a run that crosses midnight still counts.
export function validateRating(body, today) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'invalid-body' };
  const { day, rating, score, total } = body;
  if (!Number.isInteger(day) || !dayInWindow(day, today)) return { ok: false, error: 'invalid-day' };
  if (![1, 2, 3].includes(rating)) return { ok: false, error: 'invalid-rating' };
  // The Pin Drop Daily is out of 1,000 (100 a pin); the old identify Daily was
  // out of 10. A 50 cap here rejected every Pin Drop rating from Dec 4 on.
  if (!Number.isInteger(total) || total < 1 || total > MAX_TOTAL) return { ok: false, error: 'invalid-total' };
  if (!Number.isInteger(score) || score < 0 || score > total) return { ok: false, error: 'invalid-score' };
  return { ok: true, row: { day, rating, score, total } };
}

export async function handleFeedback(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const db = env && env.DB;
  if (!db) return json(503, { error: 'feedback-unavailable' });

  try {
    if (request.method === 'GET') {
      const since = getDailyNumber() - SUMMARY_DAYS + 1;
      const { results } = await db.prepare(
        `SELECT day,
                SUM(rating = 1) AS down, SUM(rating = 2) AS meh, SUM(rating = 3) AS up,
                COUNT(*) AS n
           FROM ratings WHERE day >= ?1 GROUP BY day ORDER BY day DESC`).bind(since).all();
      return json(200, { days: results });
    }

    if (request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json(400, { error: 'invalid-json' }); }
      const v = validateRating(body, getDailyNumber());
      if (!v.ok) return json(400, { error: v.error });
      const { day, rating, score, total } = v.row;
      await db.prepare('INSERT INTO ratings (day, rating, score, total, ts) VALUES (?1, ?2, ?3, ?4, ?5)')
        .bind(day, rating, score, total, Date.now()).run();
      return new Response(null, { status: 204, headers: CORS });
    }

    return json(405, { error: 'method-not-allowed' });
  } catch (e) {
    console.error('[feedback]', e);
    return json(500, { error: 'server-error' });
  }
}
