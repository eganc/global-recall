// Daily friend boards, as a Cloudflare Worker route (/api/boards).
//
// One Daily score per player per day, ranked on every board they belong to:
// 1st in the family, 5th at work, 100th in the world. src/boards.js has the
// model and the validation rules; migrations/0002_boards.sql has the tables.
//
//   GET  ?op=meta&id=CODE                       -> { id, name }
//   GET  ?op=board&id=CODE&day=N&kind=K&me=TOK  -> { id, name, day, kind, of, rank, entries }
//   POST { op: 'create', name }                 -> { id, name }
//   POST { op: 'submit', day, kind, points, score, total, ms, name, boards: [{ id, member }] }
//                                               -> { day, kind, results: [{ id, name, rank, of } | { id, error }] }
//
// The world board is the reserved id 'world' and has no row in `boards`.
// Rows older than KEEP_DAYS are deleted on each submit.
//
// Privacy posture matches the leaderboard: no accounts, no IP or user-agent
// stored. A "member" is a random token the device made when it joined that
// board; it's the write key for that row and isn't shared between boards.
// The only free text is the display name a player chose and the board name.
//
// Anti-abuse: same simplest tier as the leaderboard. Validate shapes and
// ranges, cap a private board at MAX_PER_DAY rows a day, no rate limit.
// Anyone holding a board code can post to it; that's what an invite link is.
// A board that goes bad is `DELETE FROM board_scores WHERE board = '<CODE>'`.

import { getDailyNumber } from '../src/core.js';
import {
  WORLD, makeCode, cleanCode, cleanBoardName, cleanKind, isMember,
  validateSubmit, worldInitials,
} from '../src/boards.js';

const KEEP_DAYS = 10;
const MAX_PER_DAY = 500;          // rows on one private board for one Daily
const TOP_PRIVATE = 100;
const TOP_WORLD = 25;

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

// Points first, then faster time, then whoever posted first.
const ORDER = 'ORDER BY points DESC, ms ASC, rowid ASC';
const SLOT = 'board = ?1 AND kind = ?2 AND day = ?3';

async function boardNames(db, ids) {
  const names = new Map();
  if (ids.includes(WORLD)) names.set(WORLD, 'World');
  const priv = ids.filter(id => id !== WORLD);
  if (priv.length) {
    const marks = priv.map((_, i) => `?${i + 1}`).join(',');
    const { results } = await db.prepare(`SELECT id, name FROM boards WHERE id IN (${marks})`).bind(...priv).all();
    for (const r of results) names.set(r.id, r.name);
  }
  return names;
}

function placeStmts(db, id, kind, day, member) {
  return [
    db.prepare(`SELECT 1 + (SELECT COUNT(*) FROM board_scores s WHERE s.board = m.board AND s.kind = m.kind AND s.day = m.day
                  AND (s.points > m.points OR (s.points = m.points AND (s.ms < m.ms OR (s.ms = m.ms AND s.rowid < m.rowid)))))
                  AS rank
                FROM board_scores m WHERE m.board = ?1 AND m.kind = ?2 AND m.day = ?3 AND m.member = ?4`).bind(id, kind, day, member),
    db.prepare(`SELECT COUNT(*) AS n FROM board_scores WHERE ${SLOT}`).bind(id, kind, day),
  ];
}

async function createBoard(db, body) {
  const name = cleanBoardName(body && body.name);
  if (!name) return json(400, { error: 'invalid-name' });
  for (let i = 0; i < 5; i++) {
    const id = makeCode();
    const { meta } = await db.prepare('INSERT OR IGNORE INTO boards (id, name, created) VALUES (?1, ?2, ?3)')
      .bind(id, name, Date.now()).run();
    if (meta.changes) return json(200, { id, name });
  }
  return json(500, { error: 'code-collision' });
}

async function submit(db, body) {
  const today = getDailyNumber();
  const v = validateSubmit(body, today);
  if (!v.ok) return json(400, { error: v.error });
  const { day, kind, points, score, total, ms, name, boards } = v.value;

  await db.prepare('DELETE FROM board_scores WHERE day < ?1').bind(today - KEEP_DAYS).run();
  const names = await boardNames(db, boards.map(b => b.id));

  const results = [];
  for (const { id, member } of boards) {
    if (!names.has(id)) { results.push({ id, error: 'no-board' }); continue; }
    if (id !== WORLD) {
      const row = await db.prepare(`SELECT COUNT(*) AS n,
          EXISTS (SELECT 1 FROM board_scores WHERE ${SLOT} AND member = ?4) AS mine
        FROM board_scores WHERE ${SLOT}`).bind(id, kind, day, member).first();
      if (!row.mine && row.n >= MAX_PER_DAY) { results.push({ id, error: 'board-full' }); continue; }
    }
    // OR IGNORE: the first score a member posts for a Daily is the one that
    // stands. A retried request or a replay can't overwrite it.
    const [, place, count] = await db.batch([
      db.prepare(`INSERT OR IGNORE INTO board_scores (board, kind, day, member, name, points, score, total, ms)
                  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`)
        .bind(id, kind, day, member, name, points, score, total, ms),
      ...placeStmts(db, id, kind, day, member),
    ]);
    const rank = place.results[0] ? place.results[0].rank : null;
    results.push({ id, name: names.get(id), rank, of: count.results[0].n });
  }
  return json(200, { day, kind, results });
}

async function readBoard(db, q) {
  const id = cleanCode(q.get('id'));
  const kind = cleanKind(q.get('kind'));
  const day = Number(q.get('day'));
  if (!id) return json(400, { error: 'invalid-id' });
  if (!kind) return json(400, { error: 'invalid-kind' });
  if (!Number.isInteger(day) || day < 1) return json(400, { error: 'invalid-day' });
  const names = await boardNames(db, [id]);
  if (!names.has(id)) return json(404, { error: 'no-board' });

  const world = id === WORLD;
  const me = isMember(q.get('me')) ? q.get('me') : '';
  const [top, place, count] = await db.batch([
    db.prepare(`SELECT member, name, score, total, ms FROM board_scores WHERE ${SLOT} ${ORDER} LIMIT ?4`)
      .bind(id, kind, day, world ? TOP_WORLD : TOP_PRIVATE),
    ...placeStmts(db, id, kind, day, me),
  ]);
  const entries = top.results.map((r, i) => ({
    rank: i + 1,
    name: world ? worldInitials(r.name) : (r.name || 'Someone'),
    score: r.score, total: r.total, ms: r.ms,
    me: !!me && r.member === me,
  }));
  return json(200, {
    id, name: names.get(id), day, kind,
    of: count.results[0].n,
    rank: place.results[0] ? place.results[0].rank : null,
    entries,
  });
}

async function readMeta(db, q) {
  const id = cleanCode(q.get('id'));
  if (!id) return json(400, { error: 'invalid-id' });
  const names = await boardNames(db, [id]);
  if (!names.has(id)) return json(404, { error: 'no-board' });
  return json(200, { id, name: names.get(id) });
}

export async function handleBoards(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const db = env.DB;
  if (!db) return json(503, { error: 'boards-unavailable' });
  try {
    if (request.method === 'GET') {
      const q = new URL(request.url).searchParams;
      const op = q.get('op');
      if (op === 'board') return await readBoard(db, q);
      if (op === 'meta')  return await readMeta(db, q);
      return json(400, { error: 'invalid-op' });
    }
    if (request.method === 'POST') {
      let body;
      try { body = JSON.parse(await request.text()); }
      catch { return json(400, { error: 'invalid-json' }); }
      const op = body && body.op;
      if (op === 'create') return await createBoard(db, body);
      if (op === 'submit') return await submit(db, body);
      return json(400, { error: 'invalid-op' });
    }
    return json(405, { error: 'method-not-allowed' });
  } catch (e) {
    console.error('boards', e);
    return json(500, { error: 'server-error' });
  }
}
