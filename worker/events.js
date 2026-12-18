// Event logging for the web beta, as a Cloudflare Worker route (/api/event).
//
//   POST { name, mode?, tag?, score?, total?, streak?, gap? }  -> 204
//
// Write-only. The read side is SQL against the D1 `events` table, through
// the Cloudflare connector (docs/analytics.md has the queries). Same privacy
// posture as the rating: no accounts, and no IP, user-agent or device id is
// stored. The store builds never call it.
//
// Anti-abuse is the simplest tier, like the leaderboard: shapes and ranges
// are checked, nothing is rate limited. Unknown fields are dropped.

import { getDailyNumber } from '../src/core.js';

export const EVENT_NAMES = ['open', 'start', 'finish', 'share', 'remind'];
export const EVENT_MODES = ['daily', 'sprint', 'strict', 'kids', 'name-all', 'pin'];
const TAG = /^[a-z0-9-]{1,24}$/;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}

const optInt = (v, max) => v == null || (Number.isInteger(v) && v >= 0 && v <= max);

export function validateEvent(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'invalid-body' };
  const { name, mode = null, tag = null, score = null, total = null, streak = null, gap = null } = body;
  if (!EVENT_NAMES.includes(name)) return { ok: false, error: 'invalid-name' };
  if (mode != null && !EVENT_MODES.includes(mode)) return { ok: false, error: 'invalid-mode' };
  if (tag != null && (typeof tag !== 'string' || !TAG.test(tag))) return { ok: false, error: 'invalid-tag' };
  if (!optInt(total, 1e6)) return { ok: false, error: 'invalid-total' };
  if (!optInt(score, 1e6) || (score != null && total != null && score > total)) return { ok: false, error: 'invalid-score' };
  if (!optInt(streak, 1e4)) return { ok: false, error: 'invalid-streak' };
  if (!optInt(gap, 1e5)) return { ok: false, error: 'invalid-gap' };
  return { ok: true, row: { name, mode, tag, score, total, streak, gap } };
}

export async function handleEvent(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return json(405, { error: 'method-not-allowed' });
  const db = env && env.DB;
  if (!db) return json(503, { error: 'events-unavailable' });

  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'invalid-json' }); }
  const v = validateEvent(body);
  if (!v.ok) return json(400, { error: v.error });
  const r = v.row;
  try {
    await db.prepare(
      `INSERT INTO events (ts, day, name, mode, tag, score, total, streak, gap)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`)
      .bind(Date.now(), getDailyNumber(), r.name, r.mode, r.tag, r.score, r.total, r.streak, r.gap).run();
    return new Response(null, { status: 204, headers: CORS });
  } catch (e) {
    console.error('[events]', e);
    return json(500, { error: 'server-error' });
  }
}
