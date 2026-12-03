// Cross-player leaderboard for Global Recall, as a Cloudflare Worker route.
//
// Port of the old Vercel function (api/leaderboard.js). Same contract, same
// data: the board still lives in Upstash Redis, one ZSET per mode keyed
// `lb:<mode>`:
//   member = "INITIALS|TS|NONCE"   (unique per submission)
//   score  = the game score (Sprint countries / Strict perfect count)
// Top 100 kept; lowest scores trimmed on each write.
//
// Talks to Upstash over its plain REST API with fetch rather than pulling in
// @upstash/redis, so the Worker has no dependencies to bundle. The POST path
// sends its three commands as one pipeline call, one round trip.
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
//     a single `DEL lb:sprint` wipes a board if it ever gets bad.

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

// Nonce so two identical {INITIALS, TS} submissions stay distinct members.
export function encodeMember(initials, ts) {
  const nonce = Math.floor(Math.random() * 1e9).toString(36);
  return `${initials}|${ts}|${nonce}`;
}

export function parseMember(m) {
  const [initials, tsStr] = String(m).split('|');
  return { initials: initials || 'AAA', ts: Number(tsStr) || 0 };
}

// Accept either naming: the Vercel/Upstash integration called them KV_REST_API_*.
function upstashConfig(env) {
  const url   = env.UPSTASH_REDIS_REST_URL   || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

// Runs a list of Redis commands through Upstash's /pipeline endpoint and
// returns their results in order. Throws if any command errored.
async function redis(cfg, commands, fetchImpl) {
  const res = await fetchImpl(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`upstash ${res.status}`);
  const out = await res.json();
  for (const r of out) if (r && r.error) throw new Error(`upstash: ${r.error}`);
  return out.map(r => r.result);
}

export async function handleLeaderboard(request, env, fetchImpl = fetch) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  const cfg = upstashConfig(env);
  if (!cfg) return json(503, { error: 'leaderboard-unavailable' });

  try {
    if (request.method === 'GET') {
      const mode = (new URL(request.url).searchParams.get('mode') || '').toLowerCase();
      if (!VALID_MODES.includes(mode)) return json(400, { error: 'invalid-mode' });
      // Highest first. WITHSCORES comes back interleaved: [member, score, ...].
      const [raw] = await redis(cfg, [
        ['ZRANGE', `lb:${mode}`, '0', String(TOP_N - 1), 'REV', 'WITHSCORES'],
      ], fetchImpl);
      const entries = [];
      for (let i = 0; i < (raw || []).length; i += 2) {
        const { initials, ts } = parseMember(raw[i]);
        entries.push({ initials, score: Number(raw[i + 1]) || 0, ts });
      }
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
      const member = encodeMember(initials, ts);
      const key = `lb:${mode}`;
      // Trim keeps the top TOP_N (Redis ranks ascending).
      const [, , rank] = await redis(cfg, [
        ['ZADD', key, String(score), member],
        ['ZREMRANGEBYRANK', key, '0', String(-TOP_N - 1)],
        ['ZREVRANK', key, member],
      ], fetchImpl);
      return json(200, { rank: rank == null ? null : rank + 1, onBoard: rank != null });
    }

    return json(405, { error: 'method-not-allowed' });
  } catch (e) {
    console.error('leaderboard', e);
    return json(500, { error: 'server-error' });
  }
}
