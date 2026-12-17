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

// The world board is strangers. It shows the same name as a friend board,
// unless the name trips the blocklist below; then it shows the handle.
// Kept for the old Sprint/Strict initials screen's tests.
export function worldInitials(name) {
  const s = String(name || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  return s || '???';
}

// A short English and French blocklist for names shown to strangers. It will
// miss creative spellings; a name that gets through can be hidden by hand
// (world_hidden, see worker/boards.js). BAD_PARTS match anywhere in the
// name, so only words that don't hide inside ordinary names go there; the
// rest (BAD_WORDS) match a whole word or the whole name run together.
const BAD_PARTS = [
  'fuck', 'fuk', 'fck', 'shit', 'cunt', 'nigger', 'nigga', 'niga', 'faggot', 'fagot',
  'bitch', 'whore', 'slut', 'rapist', 'nazi', 'hitler', 'porn', 'penis', 'vagina',
  'pussy', 'dildo', 'wank', 'twat', 'retard', 'asshole', 'molest', 'pedo',
  'merde', 'putain', 'salope', 'connard', 'conasse', 'connasse', 'encule', 'nique',
  'batard', 'bougnoul', 'tapette', 'couille',
];
const BAD_WORDS = new Set([
  'ass', 'arse', 'dick', 'cock', 'tit', 'tits', 'cum', 'sex', 'anal', 'anus', 'fag',
  'jizz', 'spic', 'chink', 'kike', 'coon', 'kkk', 'pute', 'bite', 'con', 'cul', 'pd',
]);
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'i' };
function nameWords(name) {
  return String(name || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[0-9@$!|]/g, (c) => LEET[c])
    .split(/[^a-z]+/).filter(Boolean);
}
export function nameIsClean(name) {
  const words = nameWords(name);
  const whole = words.join('');
  const squeezed = whole.replace(/(.)\1+/g, '$1');   // fuuuck -> fuck
  for (const w of [whole, squeezed]) {
    if (BAD_PARTS.some(p => w.includes(p))) return false;
  }
  return !BAD_WORDS.has(whole) && !BAD_WORDS.has(squeezed) && !words.some(w => BAD_WORDS.has(w));
}

// Can this name go on the world board as typed? It needs a letter (a name of
// only emoji or digits reads as broken) and has to pass the blocklist.
export function worldNameOk(name) {
  return /\p{L}/u.test(String(name || '')) && nameIsClean(name);
}

// Where a score was posted from, as Cloudflare reports it: two letters, or
// nothing for unknown (XX) and Tor (T1).
export function cleanCountry(raw) {
  const s = String(raw || '').toUpperCase();
  return /^[A-Z]{2}$/.test(s) && s !== 'XX' && s !== 'T1' ? s : '';
}

// "CA" -> the Canadian flag emoji. play.html loads a flag font, because
// Windows draws these as two letters.
export function flagEmoji(cc) {
  const s = cleanCountry(cc);
  return s ? String.fromCodePoint(...[...s].map(ch => 0x1f1e6 + ch.charCodeAt(0) - 65)) : '';
}

// A player who hasn't picked a name still needs one on the boards: a row of
// ??? reads as broken. The handle comes from the board's member token, so it
// stays the same every day on that board and tells strangers nothing. Each
// board has its own token, so handles don't link one player across boards.
export const HANDLE_ADJ = [
  'Amber', 'Brisk', 'Coral', 'Dusty', 'Eager', 'Frosty', 'Golden', 'Hazy',
  'Indigo', 'Jade', 'Keen', 'Lunar', 'Misty', 'Nimble', 'Olive', 'Plucky',
  'Quiet', 'Rusty', 'Sandy', 'Teal', 'Umber', 'Vivid', 'Windy', 'Zesty',
  'Bold', 'Calm', 'Deft', 'Fleet', 'Lucky', 'Rosy', 'Sunny', 'Wild',
];
export const HANDLE_NOUN = [
  'Otter', 'Ibis', 'Lynx', 'Yak', 'Gecko', 'Heron', 'Koala', 'Lemur',
  'Moose', 'Newt', 'Okapi', 'Panda', 'Quail', 'Robin', 'Seal', 'Tapir',
  'Viper', 'Walrus', 'Zebra', 'Bison', 'Camel', 'Dingo', 'Eagle', 'Falcon',
  'Gibbon', 'Hare', 'Kiwi', 'Llama', 'Marmot', 'Orca', 'Puffin', 'Toucan',
];
export function handleFor(member) {
  const s = String(member || '');
  if (!s) return 'Someone';
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return `${HANDLE_ADJ[h % HANDLE_ADJ.length]} ${HANDLE_NOUN[(h >>> 8) % HANDLE_NOUN.length]}`;
}

// What a board row shows: the chosen name, or the handle when there's no
// name yet. On the world board (strangers) a name that fails the blocklist
// also shows the handle.
export function boardRowName(name, member, world) {
  if (world) return worldNameOk(name) ? name : handleFor(member);
  return name || handleFor(member);
}

// A rename: the player's current name and every board row they own, so a
// name picked or changed after a post shows on all their old rows too.
export function validateRename(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'invalid-body' };
  const name = cleanName(body.name);
  if (!name) return { ok: false, error: 'invalid-name' };
  if (!Array.isArray(body.boards) || body.boards.length < 1 || body.boards.length > 21) {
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
  return { ok: true, value: { name, boards } };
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

// Is a Daily number one a player somewhere could be submitting right now?
// Shared with /api/feedback.
export function dayInWindow(day, todayNum) {
  return day >= todayNum - 2 && day <= todayNum + 1;
}

// Validate a score submission body. Returns { ok, error?, value? }.
export function validateSubmit(body, todayNum) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'invalid-body' };
  const day = Number(body.day);
  // todayNum is the server's UTC Daily; players run on their own date, which
  // is UTC-1..UTC+1. One more day back covers a run that crosses the player's
  // midnight or an offline result retried the next day.
  if (!Number.isInteger(day) || !dayInWindow(day, todayNum)) {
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
  // Optional per-pin points, for the boards' stats. They have to add up to
  // the points posted; anything off is dropped rather than refused, so a
  // client bug never costs anyone their score.
  const pins = cleanPins(body.pins, points);
  return {
    ok: true,
    value: { day, kind, points, score, total, ms: Math.floor(ms), name: cleanName(body.name), boards, pins },
  };
}

export const PINS_MAX = 20;
export const PIN_POINTS_MAX = 100;
// [100, 56, 0, …] -> '100,56,0,…', or '' when missing or not a fit.
export function cleanPins(raw, points) {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > PINS_MAX) return '';
  let sum = 0;
  for (const p of raw) {
    if (!Number.isInteger(p) || p < 0 || p > PIN_POINTS_MAX) return '';
    sum += p;
  }
  return sum === points ? raw.join(',') : '';
}

// ── A board's week ─────────────────────────────────────────────────
// GET ?op=week gives the last WEEK_DAYS Dailies of a board: every player's
// score each day (private boards; World only sends yours), the count and
// average each day, and per-question pin averages for days the reader may
// see. These turn that into the strip and the STATS tab. Shared with
// play.html (mirrored).

export const WEEK_DAYS = 7;
export const RIGHT_COUNTRY_PTS = 50;   // a pin this good landed in the right country (src/pin.js)

// Pin averages for a day are spoilers until that Daily is over everywhere,
// unless the reader has played it. todayNum is the server's UTC Daily;
// players run up to a day ahead of it.
export function pinsVisible(day, todayNum, played) {
  return played || day < todayNum - 1;
}

// Rows of pins strings -> { n, avg: [...], right: [...] } per question.
export function pinTally(pinsList) {
  const sums = [], right = [], counts = [];
  let n = 0;
  for (const s of pinsList) {
    if (!s) continue;
    const ps = String(s).split(',').map(Number);
    n++;
    ps.forEach((p, i) => {
      sums[i] = (sums[i] || 0) + p;
      counts[i] = (counts[i] || 0) + 1;
      right[i] = (right[i] || 0) + (p >= RIGHT_COUNTRY_PTS ? 1 : 0);
    });
  }
  return { n, avg: sums.map((t, i) => Math.round(t / counts[i])), right };
}

// Day winner: most points, then faster. Ties beyond that share nothing:
// the first one listed keeps it, as on the board.
function dayWinner(players, day) {
  let best = null;
  for (const p of players) {
    const r = p.days[day];
    if (r && (!best || r.score > best.r.score || (r.score === best.r.score && r.ms < best.r.ms))) best = { p, r };
  }
  return best && best.p;
}

// Everything the strip and STATS tab show, from an op=week answer.
// minPins: how many pins a question needs before it can be called hardest
// (2 on a friend board, more on World).
export function weekStats(week, { minPins = 2 } = {}) {
  const days = week.days || [];
  const players = (week.players || []).map(p => ({ ...p, days: p.days || {} }));
  const winners = {};   // day -> index into players
  for (const d of days) { const w = dayWinner(players, d); if (w) winners[d] = players.indexOf(w); }
  const rows = players.map((p, idx) => {
    const played = days.filter(d => p.days[d]);
    const scores = played.map(d => p.days[d].score);
    const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
    const avgMs = played.length ? Math.round(played.reduce((a, d) => a + p.days[d].ms, 0) / played.length) : 0;
    // Least-squares slope of score over the week's days, points per day.
    let rise = 0;
    if (played.length >= 3) {
      const xs = played.map(d => d), mx = xs.reduce((a, b) => a + b, 0) / xs.length;
      let num = 0, den = 0;
      xs.forEach((x, i) => { num += (x - mx) * (scores[i] - avg); den += (x - mx) ** 2; });
      rise = den ? Math.round(num / den) : 0;
    }
    const best = played.reduce((b, d) => (!b || p.days[d].score > p.days[b].score ? d : b), null);
    return { idx, name: p.name, me: !!p.me, played: played.length, avg, avgMs, rise, best,
      wins: days.filter(d => winners[d] === idx).length };
  });
  rows.sort((a, b) => b.played - a.played || b.avg - a.avg);

  const active = rows.filter(r => r.played);
  const top = (list, key, dir = 1) => {   // dir -1: lowest wins
    if (!list.length) return null;
    const v = Math.max(...list.map(r => dir * r[key]));
    return { names: list.filter(r => dir * r[key] === v).map(r => r.name), value: dir * v };
  };
  const awards = {};
  if (active.length >= 2) {
    const w = top(active.filter(r => r.wins), 'wins');
    if (w && (w.value >= 2 || w.names.length === 1)) awards.wins = w;   // not a five-way tie on one win each
    awards.played = top(active, 'played');
    let bestDay = null;
    for (const p of players) for (const d of days) {
      const r = p.days[d];
      if (r && (!bestDay || r.score > bestDay.score)) bestDay = { name: p.name, score: r.score, day: d };
    }
    awards.best = bestDay;
    const steady = active.filter(r => r.played >= 3);
    const rise = top(steady.filter(r => r.rise > 0), 'rise');
    if (rise) awards.rise = rise;
    const quick = top(steady, 'avgMs', -1);
    if (quick) awards.quick = quick;
    const avg = top(steady, 'avg');
    if (avg) awards.avg = avg;
  }

  const qs = [];
  for (const d of days) {
    const t = week.pins && week.pins[d];
    if (!t || t.n < minPins) continue;
    t.avg.forEach((avg, i) => qs.push({ day: d, i, avg, right: t.right[i], n: t.n }));
  }
  const hardest = [...qs].sort((a, b) => a.avg - b.avg || a.right - b.right).slice(0, 3);
  const easiest = [...qs].sort((a, b) => b.avg - a.avg || b.right - a.right)
    .filter(q => !hardest.includes(q)).slice(0, 1);
  return { days, players, winners, rows, awards, hardest, easiest };
}

// Where a run would land on a board the player hasn't joined yet (a footsteps
// link that carries the sharer's board): the board's top rows with "you"
// slotted in the server's order, by score, then time. `of` is how many have
// played; when the board has more than the rows sent and you'd fall below
// them, your rank isn't known and comes back null.
export function landPreview(entries, mine, of = 0, max = 5) {
  const rows = (entries || []).map(e => ({ name: e.name, score: e.score, total: e.total, ms: e.ms, me: false }));
  const you = { name: '', score: mine.score, total: mine.total, ms: mine.ms, me: true };
  let i = rows.findIndex(e => e.score < you.score || (e.score === you.score && e.ms > you.ms));
  if (i < 0) i = rows.length;
  rows.splice(i, 0, you);
  const out = rows.map((e, k) => ({ ...e, rank: k + 1 }));
  if (i === rows.length - 1 && of > rows.length - 1) out[i].rank = null;
  return i < max ? out.slice(0, max) : [...out.slice(0, max - 1), out[i]];
}
