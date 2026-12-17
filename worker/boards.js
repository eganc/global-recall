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
//   POST { op: 'rename', name, boards: [{ id, member }] }  -> { updated }   name onto this player's existing rows
//   GET  ?op=week&id=CODE&day=N&kind=K&me=TOK   -> { id, day, kind, days, players: [{ name, me, days: { N: { score, total, ms } } }],
//                                                    count: { N: { n, avg } }, pins: { N: { n, avg: [...], right: [...] } } }
//        the WEEK_DAYS Dailies up to N: every player on a private board; on World the week's top 10, each day's winner and you
//   GET  ?op=mine&me=TOK&kind=K                 -> { days: [{ day, points, score, total, ms }] }  this World token's recent Dailies
//   POST { op: 'transfer', bundle }             -> { code, expires }   (src/devices.js)
//   POST { op: 'claim', code }                  -> { bundle }          one use, 15 minutes
//
// The world board is the reserved id 'world' and has no row in `boards`.
// Rows older than KEEP_DAYS are deleted on each submit.
//
// Privacy posture matches the leaderboard: no accounts, no IP or user-agent
// stored. Each row keeps the country the score came from (Cloudflare's
// request.cf.country, two letters) for the flag on the World board.
// World names go through a blocklist (src/boards.js) and world_hidden. A "member" is a random token the device made when it joined that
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
  validateSubmit, validateRename, boardRowName, cleanCountry,
  WEEK_DAYS, pinsVisible, pinTally,
} from '../src/boards.js';
import {
  makeTransferCode, cleanTransferCode, cleanBundle, sha256Hex, BUNDLE_MAX, TRANSFER_MINUTES,
} from '../src/devices.js';

const KEEP_DAYS = 10;
const MAX_PER_DAY = 500;          // rows on one private board for one Daily
const TOP_PRIVATE = 100;
const TOP_WORLD = 25;
const WORLD_WEEK_TOP = 10;      // players in World's week strip, plus day winners and you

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

async function submit(db, body, country) {
  const today = getDailyNumber();
  const v = validateSubmit(body, today);
  if (!v.ok) return json(400, { error: v.error });
  const { day, kind, points, score, total, ms, name, boards, pins } = v.value;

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
      db.prepare(`INSERT OR IGNORE INTO board_scores (board, kind, day, member, name, points, score, total, ms, country, pins)
                  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`)
        .bind(id, kind, day, member, name, points, score, total, ms, country, pins),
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
    db.prepare(`SELECT member, name, score, total, ms, country,
        EXISTS (SELECT 1 FROM world_hidden h WHERE h.member = board_scores.member) AS hidden
        FROM board_scores WHERE ${SLOT} ${ORDER} LIMIT ?4`)
      .bind(id, kind, day, world ? TOP_WORLD : TOP_PRIVATE),
    ...placeStmts(db, id, kind, day, me),
  ]);
  const entries = top.results.map((r, i) => ({
    rank: i + 1,
    name: boardRowName(world && r.hidden ? '' : r.name, r.member, world),
    ...(world && r.country ? { country: r.country } : {}),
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

// A board's last WEEK_DAYS Dailies, for the week strip and STATS. A private
// board sends every player's scores, grouped by member token (the token
// itself never leaves); World sends the week's leaders, day winners and the
// reader, under the names the World board would show. Pin averages come per question and per day, never
// per player, and a day's only once the reader has played it or it's over
// everywhere, so they can't spoil the Daily.
async function readWeek(db, q) {
  const id = cleanCode(q.get('id'));
  const kind = cleanKind(q.get('kind'));
  const day = Number(q.get('day'));
  if (!id) return json(400, { error: 'invalid-id' });
  if (!kind) return json(400, { error: 'invalid-kind' });
  const today = getDailyNumber();
  if (!Number.isInteger(day) || day < 1 || day > today + 1) return json(400, { error: 'invalid-day' });
  const names = await boardNames(db, [id]);
  if (!names.has(id)) return json(404, { error: 'no-board' });
  const world = id === WORLD;
  const me = isMember(q.get('me')) ? q.get('me') : '';
  const first = day - WEEK_DAYS + 1;
  const RANGE = 'board = ?1 AND kind = ?2 AND day BETWEEN ?3 AND ?4';

  // World is thousands of strangers: send the week's top WORLD_WEEK_TOP by
  // total, each day's winner (so the crowns and awards are right) and you.
  let members = null;
  if (world) {
    const [top, winners] = await db.batch([
      db.prepare(`SELECT member FROM board_scores WHERE ${RANGE}
          GROUP BY member ORDER BY SUM(score) DESC, MIN(rowid) LIMIT ?5`).bind(id, kind, first, day, WORLD_WEEK_TOP),
      db.prepare(`SELECT member FROM (SELECT member, ROW_NUMBER() OVER (PARTITION BY day ${ORDER}) AS n
          FROM board_scores WHERE ${RANGE}) WHERE n = 1`).bind(id, kind, first, day),
    ]);
    members = [...new Set([...top.results, ...winners.results].map(r => r.member).concat(me ? [me] : []))];
  }
  const marks = members ? members.map((_, i) => `?${i + 5}`).join(',') : '';
  const [rows, count, pinRows] = await db.batch([
    db.prepare(`SELECT member, name, day, score, total, ms, country,
        EXISTS (SELECT 1 FROM world_hidden h WHERE h.member = board_scores.member) AS hidden
        FROM board_scores
        WHERE ${RANGE} ${members ? `AND member IN (${marks || "''"})` : ''} ORDER BY day, rowid`)
      .bind(id, kind, first, day, ...(members || [])),
    db.prepare(`SELECT day, COUNT(*) AS n, ROUND(AVG(score)) AS avg FROM board_scores WHERE ${RANGE} GROUP BY day`)
      .bind(id, kind, first, day),
    db.prepare(`SELECT day, pins FROM board_scores WHERE ${RANGE} AND pins <> ''`).bind(id, kind, first, day),
  ]);

  const byMember = new Map();
  const mine = new Set();
  for (const r of rows.results) {
    let p = byMember.get(r.member);
    if (!p) byMember.set(r.member, p = { name: '', me: !!me && r.member === me, days: {} });
    // Latest row's name and flag win. World names go through the same
    // blocklist and hide list as the World board.
    p.name = boardRowName(world && r.hidden ? '' : r.name, r.member, world);
    if (world && r.country) p.country = r.country;
    p.days[r.day] = { score: r.score, total: r.total, ms: r.ms };
    if (p.me) mine.add(r.day);
  }
  const perDay = {};
  for (const r of pinRows.results) {
    if (!pinsVisible(r.day, today, mine.has(r.day))) continue;
    (perDay[r.day] = perDay[r.day] || []).push(r.pins);
  }
  const pins = {};
  for (const [d, list] of Object.entries(perDay)) pins[d] = pinTally(list);
  const counts = {};
  for (const r of count.results) counts[r.day] = { n: r.n, avg: r.avg };

  const days = [];
  for (let d = first; d <= day; d++) days.push(d);
  return json(200, { id, day, kind, days, players: [...byMember.values()], count: counts, pins });
}

// The Dailies a World token posted in the last KEEP_DAYS, so a second device
// can tell its player already played. Only the token's owner has the token.
async function readMine(db, q) {
  const me = q.get('me');
  const kind = cleanKind(q.get('kind'));
  if (!isMember(me)) return json(400, { error: 'invalid-member' });
  if (!kind) return json(400, { error: 'invalid-kind' });
  const { results } = await db.prepare(`SELECT day, points, score, total, ms FROM board_scores
      WHERE board = ?1 AND kind = ?2 AND member = ?3 AND day >= ?4 ORDER BY day`)
    .bind(WORLD, kind, me, getDailyNumber() - KEEP_DAYS).all();
  return json(200, { days: results });
}

// A player's name lives on their device and is copied onto each row when they
// post, so a name picked after posting (or a change) would leave old rows
// behind: one player, two names. The client sends its current name and every
// board token it holds; only the token's holder can write that row.
async function rename(db, body) {
  const v = validateRename(body);
  if (!v.ok) return json(400, { error: v.error });
  const { name, boards } = v.value;
  const res = await db.batch(boards.map(({ id, member }) =>
    db.prepare('UPDATE board_scores SET name = ?1 WHERE board = ?2 AND member = ?3 AND name <> ?1')
      .bind(name, id, member)));
  return json(200, { updated: res.reduce((n, r) => n + ((r.meta && r.meta.changes) || 0), 0) });
}

async function makeTransfer(db, body) {
  const bundle = cleanBundle(body && body.bundle);
  if (!bundle) return json(400, { error: 'invalid-bundle' });
  const text = JSON.stringify(bundle);
  if (text.length > BUNDLE_MAX) return json(400, { error: 'invalid-bundle' });
  const now = Date.now();
  await db.prepare('DELETE FROM transfer_codes WHERE expires_at < ?1').bind(now).run();
  const expires = now + TRANSFER_MINUTES * 60000;
  const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  for (let i = 0; i < 5; i++) {
    const code = makeTransferCode(rand);
    const { meta } = await db.prepare('INSERT OR IGNORE INTO transfer_codes (code_hash, bundle, expires_at) VALUES (?1, ?2, ?3)')
      .bind(await sha256Hex(code), text, expires).run();
    if (meta.changes) return json(200, { code, expires });
  }
  return json(500, { error: 'code-collision' });
}

// One use: the row is deleted by the same statement that reads it, so two
// devices can't both take a code. Unknown, used and expired all answer the
// same not-found.
async function claimTransfer(db, body) {
  const code = cleanTransferCode(body && body.code);
  if (!code) return json(400, { error: 'invalid-code' });
  const row = await db.prepare('DELETE FROM transfer_codes WHERE code_hash = ?1 AND expires_at >= ?2 RETURNING bundle')
    .bind(await sha256Hex(code), Date.now()).first();
  if (!row) return json(404, { error: 'no-code' });
  return json(200, { bundle: JSON.parse(row.bundle) });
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
      if (op === 'mine')  return await readMine(db, q);
      if (op === 'week')  return await readWeek(db, q);
      return json(400, { error: 'invalid-op' });
    }
    if (request.method === 'POST') {
      let body;
      try { body = JSON.parse(await request.text()); }
      catch { return json(400, { error: 'invalid-json' }); }
      const op = body && body.op;
      if (op === 'create') return await createBoard(db, body);
      if (op === 'submit') return await submit(db, body, cleanCountry(request.cf && request.cf.country));
      if (op === 'rename') return await rename(db, body);
      if (op === 'transfer') return await makeTransfer(db, body);
      if (op === 'claim') return await claimTransfer(db, body);
      return json(400, { error: 'invalid-op' });
    }
    return json(405, { error: 'method-not-allowed' });
  } catch (e) {
    console.error('boards', e);
    return json(500, { error: 'server-error' });
  }
}
