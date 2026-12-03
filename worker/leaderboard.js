// Cross-player leaderboard for Global Recall, as a Cloudflare Worker route.
//
// Same contract as the old Vercel function (api/leaderboard.js): GET returns
// a mode's top 100, POST adds a score and says where it landed. Storage is a
// D1 table (migrations/0001_scores.sql), one row per submission, trimmed to
// the top 100 per mode on each write. Ties rank by arrival order.
//
// Privacy posture (locked):
//   - No PII collected. {initials, score, mode, ts} is the entire record.
//   - No IP / user-agent / device ID stored. (Cloudflare logs requests for
//     platform reasons; that's outside this code's scope.)
//   - No auth, no accounts, no tokens. The local board is the player's
//     truth; this board is shared glory.
//
// Anti-abuse posture (locked, simplest tier):
//   - Server validates score range, mode, initials shape.
//   - No rate limit. Trimming-to-top-100 + score caps bound the damage, and
//     `DELETE FROM scores WHERE mode = 'sprint'` wipes a board if it ever
//     gets bad.

export const VALID_MODES = ['sprint', 'strict'];
export const MIN_SCORE = 1;
export const MAX_SCORE = 200;  // full country count (Strict can name them all)
export const TOP_N = 100;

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

export function cleanInitials(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 3)
    .padEnd(3, 'A');
}

const BOARD_ORDER = 'ORDER BY score DESC, id ASC';

export async function handleLeaderboard(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  const db = env.DB;
  if (!db) return json(503, { error: 'leaderboard-unavailable' });

  try {
    if (request.method === 'GET') {
      const mode = (new URL(request.url).searchParams.get('mode') || '').toLowerCase();
      if (!VALID_MODES.includes(mode)) return json(400, { error: 'invalid-mode' });
      const { results } = await db.prepare(
        `SELECT initials, score, ts FROM scores WHERE mode = ?1 ${BOARD_ORDER} LIMIT ?2`
      ).bind(mode, TOP_N).all();
      const entries = results.map(r => ({ initials: r.initials, score: r.score, ts: r.ts }));
      return json(200, { entries });
    }

    if (request.method === 'POST') {
      let body;
      try { body = JSON.parse(await request.text()); }
      catch { return json(400, { error: 'invalid-json' }); }
      if (!body || typeof body !== 'object') return json(400, { error: 'invalid-body' });

      const mode  = String(body.mode || '').toLowerCase();
      const score = Number(body.score);
      if (!VALID_MODES.includes(mode)) return json(400, { error: 'invalid-mode' });
      if (!Number.isInteger(score) || score < MIN_SCORE || score > MAX_SCORE) {
        return json(400, { error: 'invalid-score' });
      }
      const initials = cleanInitials(body.initials);
      // Honour the client's timestamp when it's sane. ts isn't PII (it's shown
      // as the entry date), and letting the client own it means the client can
      // spot its own rows on the global board by {initials, score, ts} without
      // any account or device id reaching the server. Falls back to now.
      const clientTs = Number(body.ts);
      const now = Date.now();
      const ts = (Number.isFinite(clientTs) && clientTs > 1.5e12 && clientTs <= now + 86400000)
        ? Math.floor(clientTs) : now;
      const { id } = await db.prepare(
        'INSERT INTO scores (mode, initials, score, ts) VALUES (?1, ?2, ?3, ?4) RETURNING id'
      ).bind(mode, initials, score, ts).first();
      const [, place] = await db.batch([
        db.prepare(`DELETE FROM scores WHERE mode = ?1 AND id NOT IN
                    (SELECT id FROM scores WHERE mode = ?1 ${BOARD_ORDER} LIMIT ?2)`).bind(mode, TOP_N),
        db.prepare(`SELECT EXISTS (SELECT 1 FROM scores WHERE id = ?3) AS kept,
                           (SELECT COUNT(*) FROM scores WHERE mode = ?1
                              AND (score > ?2 OR (score = ?2 AND id < ?3))) AS ahead`).bind(mode, score, id),
      ]);
      const { kept, ahead } = place.results[0];
      return json(200, { rank: kept ? ahead + 1 : null, onBoard: !!kept });
    }

    return json(405, { error: 'method-not-allowed' });
  } catch (e) {
    console.error('leaderboard', e);
    return json(500, { error: 'server-error' });
  }
}
