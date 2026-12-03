// Daily friend boards: the pure bits shared by worker/boards.js and play.html.
//
// The model: you play the Daily once, and that one score is ranked on every
// board you belong to — family, work, whatever — plus the world board that
// everyone who plays is on. No accounts. A board is a short code; being "in"
// a board is a random member token this device made when it joined, kept in
// localStorage and never tied to anything else. Each board gets its own token,
// so the server can't link one player's boards together.
//
// play.html mirrors the client-side helpers inline (search "Mirror of
// src/boards.js"). The server imports this file directly.

export const WORLD = 'world';

// Board codes: 6 chars, no 0/O/1/I/L so they survive being read out loud.
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LEN = 6;

export const NAME_MAX = 14;         // player display name
export const BOARD_NAME_MAX = 24;   // "Cheung family", "Thursday trivia"
export const POINTS_MAX = 1_000_000;
export const MS_MAX = 24 * 3600 * 1000;
// Composite rank score: points first, then faster time. Fits well inside
// the 2^53 a Redis double holds exactly (1e6 * 1e8 = 1e14).
export const MS_SLOTS = 1e8;

export function makeCode(rand = Math.random) {
  let s = '';
  for (let i = 0; i < CODE_LEN; i++) s += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return s;
}

// Accepts what people paste: lowercase, spaces, a whole invite URL.
export function cleanCode(raw) {
  let s = String(raw || '').trim();
  const m = s.match(/[?&]join=([^&#\s]+)/i);
  if (m) s = m[1];
  s = s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s === WORLD.toUpperCase()) return WORLD;
  if (s.length !== CODE_LEN) return null;
  for (const ch of s) if (!CODE_ALPHABET.includes(ch)) return null;
  return s;
}

// Member tokens double as the write key for your row, so they're long and
// random: 16 chars of base36, about 80 bits. Always starts with a letter,
// because the Upstash client JSON-parses values it reads back and an
// all-digit token would come home as a (rounded) number.
export function makeMember(rand = Math.random) {
  let s = String.fromCharCode(97 + Math.floor(rand() * 26));
  while (s.length < 16) s += Math.floor(rand() * 36).toString(36);
  return s;
}
export function isMember(raw) {
  return typeof raw === 'string' && /^[a-z][a-z0-9]{15}$/.test(raw);
}

// Free text that other people will see. Strip control chars and anything
// that could be markup, collapse spaces, cap the length.
function cleanText(raw, max) {
  return String(raw || '')
    .replace(/[\u0000-\u001f\u007f<>&"'`\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}
export function cleanName(raw)      { return cleanText(raw, NAME_MAX); }
export function cleanBoardName(raw) { return cleanText(raw, BOARD_NAME_MAX); }

// The world board is strangers, so it shows arcade initials, not free text.
export function worldInitials(name) {
  const s = String(name || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  return s || '???';
}

// Scoring variant, so a change to the Daily's format never ranks old-style
// scores against new ones on the same day.
export function cleanKind(raw) {
  const s = String(raw || '');
  return /^[a-z0-9]{2,8}$/.test(s) ? s : null;
}

export function rankScore(points, ms) {
  const t = Math.min(Math.max(0, Math.floor(ms)), MS_SLOTS - 1);
  return points * MS_SLOTS + (MS_SLOTS - 1 - t);
}

// Today's Daily, 10 countries, identify. Points rank by countries named,
// then by how many were named on sight (no hint).
export function dailyIdPoints(named, perfect) {
  return named * 100 + perfect;
}

// 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st.
export function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
}

// Validate a score submission body. Returns { ok, error?, value? }.
export function validateSubmit(body, todayNum) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'invalid-body' };
  const day = Number(body.day);
  // The Daily number is UTC-based. Accept yesterday too: someone finishing
  // just after midnight UTC, or an offline result being retried.
  if (!Number.isInteger(day) || day < todayNum - 1 || day > todayNum) {
    return { ok: false, error: 'invalid-day' };
  }
  const kind = cleanKind(body.kind);
  if (!kind) return { ok: false, error: 'invalid-kind' };
  const points = Number(body.points);
  if (!Number.isInteger(points) || points < 0 || points > POINTS_MAX) {
    return { ok: false, error: 'invalid-points' };
  }
  const score = Number(body.score), total = Number(body.total);
  if (!Number.isInteger(total) || total < 1 || total > POINTS_MAX
      || !Number.isInteger(score) || score < 0 || score > total) {
    return { ok: false, error: 'invalid-score' };
  }
  const ms = Number(body.ms);
  if (!Number.isFinite(ms) || ms < 0 || ms > MS_MAX) return { ok: false, error: 'invalid-ms' };
  if (!Array.isArray(body.boards) || body.boards.length < 1 || body.boards.length > 20) {
    return { ok: false, error: 'invalid-boards' };
  }
  const boards = [];
  const seen = new Set();
  for (const b of body.boards) {
    const id = cleanCode(b && b.id);
    if (!id || seen.has(id) || !isMember(b.member)) return { ok: false, error: 'invalid-boards' };
    seen.add(id);
    boards.push({ id, member: b.member });
  }
  return {
    ok: true,
    value: { day, kind, points, score, total, ms: Math.floor(ms), name: cleanName(body.name), boards },
  };
}
