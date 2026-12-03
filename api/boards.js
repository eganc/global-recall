// Daily friend boards for Global Recall.
//
// One Daily score per player per day, ranked on every board they belong to:
// 1st in the family, 5th at work, 100th in the world. See src/boards.js for
// the model and the validation rules.
//
// Storage: the same Upstash Redis as /api/leaderboard.
//   bm:<CODE>                     JSON { name, created }      board meta, no expiry
//   bd:<CODE>:<kind>:<day>        ZSET member -> rankScore    one row per member, NX
//   bi:<CODE>:<kind>:<day>        HASH member -> { n, s, t, ms }  what the row displays
// The world board is the reserved id `world` and has no meta key. Day keys
// expire after DAY_TTL, so old standings clean themselves up.
//
// Privacy posture matches /api/leaderboard: no accounts, no IP or user-agent
// stored. A "member" is a random token the device made when it joined that
// board; it's the write key for that row and isn't shared between boards.
// The only free text is the display name a player chose and the board name.
//
// Anti-abuse: same simplest tier as the leaderboard. Validate shapes and
// ranges, cap a private board at MAX_PER_DAY rows a day, no rate limit.
// Anyone holding a board code can post to it; that's the point of an invite
// link. A board that goes bad is one `del` away.

import { Redis } from '@upstash/redis';
import { getDailyNumber } from '../src/core.js';
import {
  WORLD, makeCode, cleanCode, cleanBoardName, cleanKind, isMember,
  rankScore, validateSubmit, worldInitials,
} from '../src/boards.js';

const DAY_TTL = 10 * 86400;      // seconds
const MAX_PER_DAY = 500;          // rows on one private board for one day
const TOP_PRIVATE = 100;
const TOP_WORLD = 25;

let redis;
function getRedis() {
  if (redis) return redis;
  const url   = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  redis = new Redis({ url, token });
  return redis;
}

// Upstash deserializes JSON values for us; a plain string comes back when
// something else wrote the key. Accept both.
function asObj(v) {
  if (v && typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
}

const metaKey = (id) => `bm:${id}`;
const dayKey  = (id, kind, day) => `bd:${id}:${kind}:${day}`;
const infoKey = (id, kind, day) => `bi:${id}:${kind}:${day}`;

async function boardName(r, id) {
  if (id === WORLD) return 'World';
  const meta = asObj(await r.get(metaKey(id)));
  return meta ? meta.name : null;
}

async function createBoard(r, body) {
  const name = cleanBoardName(body && body.name);
  if (!name) return [400, { error: 'invalid-name' }];
  for (let i = 0; i < 5; i++) {
    const id = makeCode();
    const ok = await r.set(metaKey(id), JSON.stringify({ name, created: Date.now() }), { nx: true });
    if (ok) return [200, { id, name }];
  }
  return [500, { error: 'code-collision' }];
}

async function submit(r, body) {
  const v = validateSubmit(body, getDailyNumber());
  if (!v.ok) return [400, { error: v.error }];
  const { day, kind, points, score, total, ms, name, boards } = v.value;
  const rs = rankScore(points, ms);
  const info = JSON.stringify({ n: name, s: score, t: total, ms });

  const results = await Promise.all(boards.map(async ({ id, member }) => {
    const bname = await boardName(r, id);
    if (bname == null) return { id, error: 'no-board' };
    const zk = dayKey(id, kind, day), hk = infoKey(id, kind, day);
    if (id !== WORLD) {
      const [count, existing] = await Promise.all([r.zcard(zk), r.zscore(zk, member)]);
      if (existing == null && count >= MAX_PER_DAY) return { id, error: 'board-full' };
    }
    // NX: the first score a member posts for a day is the one that stands.
    // A retried request or a replay can't overwrite it.
    const added = await r.zadd(zk, { nx: true }, { score: rs, member });
    if (added) {
      await r.hset(hk, { [member]: info });
      await Promise.all([r.expire(zk, DAY_TTL), r.expire(hk, DAY_TTL)]);
    }
    const [rank, of] = await Promise.all([r.zrevrank(zk, member), r.zcard(zk)]);
    return { id, name: bname, rank: rank == null ? null : rank + 1, of };
  }));
  return [200, { day, kind, results }];
}

async function readBoard(r, q) {
  const id = cleanCode(q.id);
  const kind = cleanKind(q.kind);
  const day = Number(q.day);
  if (!id) return [400, { error: 'invalid-id' }];
  if (!kind) return [400, { error: 'invalid-kind' }];
  if (!Number.isInteger(day) || day < 1) return [400, { error: 'invalid-day' }];
  const name = await boardName(r, id);
  if (name == null) return [404, { error: 'no-board' }];

  const zk = dayKey(id, kind, day), hk = infoKey(id, kind, day);
  const top = id === WORLD ? TOP_WORLD : TOP_PRIVATE;
  const me = isMember(q.me) ? q.me : null;
  const [raw, of, myRank] = await Promise.all([
    r.zrange(zk, 0, top - 1, { rev: true }),
    r.zcard(zk),
    me ? r.zrevrank(zk, me) : null,
  ]);
  const members = Array.isArray(raw) ? raw.map(String) : [];
  const infos = members.length ? await r.hmget(hk, ...members) : null;
  const entries = members.map((m, i) => {
    // hmget comes back as an object keyed by field on the Upstash client.
    const inf = asObj(infos && (Array.isArray(infos) ? infos[i] : infos[m])) || {};
    return {
      rank: i + 1,
      name: id === WORLD ? worldInitials(inf.n) : (inf.n || 'Someone'),
      score: inf.s ?? null,
      total: inf.t ?? null,
      ms: inf.ms ?? null,
      me: m === me,
    };
  });
  return [200, { id, name, day, kind, of, rank: myRank == null ? null : myRank + 1, entries }];
}

async function readMeta(r, q) {
  const id = cleanCode(q.id);
  if (!id) return [400, { error: 'invalid-id' }];
  const name = await boardName(r, id);
  if (name == null) return [404, { error: 'no-board' }];
  return [200, { id, name }];
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

// Exported for tests, which pass an in-memory Redis.
export async function route(r, method, query, body) {
  if (method === 'GET') {
    const op = String(query.op || '');
    if (op === 'board') return readBoard(r, query);
    if (op === 'meta')  return readMeta(r, query);
    return [400, { error: 'invalid-op' }];
  }
  if (method === 'POST') {
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { return [400, { error: 'invalid-json' }]; }
    }
    const op = String((body && body.op) || '');
    if (op === 'create') return createBoard(r, body);
    if (op === 'submit') return submit(r, body);
    return [400, { error: 'invalid-op' }];
  }
  return [405, { error: 'method-not-allowed' }];
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const r = getRedis();
  if (!r) return res.status(503).json({ error: 'boards-unavailable' });
  try {
    const [status, json] = await route(r, req.method, req.query || {}, req.body);
    return res.status(status).json(json);
  } catch (e) {
    console.error('boards', e);
    return res.status(500).json({ error: 'server-error' });
  }
}
