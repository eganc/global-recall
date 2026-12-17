// Playing on more than one device, without an account.
//
// There's no player on the server: who you are is the token your device
// made for the World board (`gr_boards.world`). It's the write key for your
// World row, it never leaves your devices except to /api/boards, and nobody
// else sees it. Bringing a second device in means giving it that token, your
// friend boards and your Daily state, so both devices post as the same
// player and the boards' "first score stands" keeps one row per player.
//
// The hand-off is a transfer code, as in Cairn: the old device uploads its
// identity, the server keeps it for 15 minutes under the code's hash, and the
// new device trades the code for it once. After that, each device asks the
// server which Dailies its World token has posted (`op=mine`) and takes in
// any it didn't play itself, so played-today and the streak follow you.
//
// Mirrored inline in play.html ("Mirror of src/devices.js"); tests live here.

import { CODE_ALPHABET, WORLD, isMember, cleanCode, cleanName, cleanBoardName, handleFor } from './boards.js';

export const TRANSFER_CODE_LEN = 8;
export const TRANSFER_MINUTES = 15;
export const BUNDLE_MAX = 4000;      // bytes of JSON the server will hold
export const BUNDLE_BOARDS_MAX = 12;

export function makeTransferCode(rand = Math.random) {
  let s = '';
  for (let i = 0; i < TRANSFER_CODE_LEN; i++) s += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return s;
}

// "ABCD-2345", a pasted link (#claim= or ?claim=), lower case, spaces: all fine.
export function cleanTransferCode(raw) {
  let s = String(raw || '').trim();
  const m = s.match(/[#?&]claim=([^&#\s]+)/i);
  if (m) s = m[1];
  s = s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length !== TRANSFER_CODE_LEN) return null;
  for (const ch of s) if (!CODE_ALPHABET.includes(ch)) return null;
  return s;
}

export function formatTransferCode(code) {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

// localDayNumber and the Daily number both count whole local days, so they
// differ by a constant on any one device. Bundles and the server speak Daily
// numbers; gr_daily speaks local days.
function toDailyNum(localDay, todayNum, localToday) { return localDay - localToday + todayNum; }
function toLocalDay(dailyNum, todayNum, localToday) { return dailyNum - todayNum + localToday; }

// What a device hands over. `boards` is gr_boards, `daily` is gr_daily.
export function packIdentity(boards, daily, todayNum, localToday) {
  const d = daily || {};
  return {
    v: 1,
    name: boards.name || '',
    world: boards.world,
    boards: (boards.list || []).slice(0, BUNDLE_BOARDS_MAX).map(b => ({ id: b.id, name: b.name, member: b.member })),
    daily: Number.isInteger(d.lastDay) ? {
      day: toDailyNum(d.lastDay, todayNum, localToday),
      streak: d.streak || 0, longest: d.longestStreak || 0,
      score: d.lastScore || 0, total: d.lastTotal || 0,
    } : null,
  };
}

const int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;

// Server and client both run this; anything off returns null.
export function cleanBundle(raw) {
  const b = raw && typeof raw === 'object' ? raw : null;
  if (!b || b.v !== 1 || !isMember(b.world)) return null;
  if (!Array.isArray(b.boards) || b.boards.length > BUNDLE_BOARDS_MAX) return null;
  const boards = [];
  for (const x of b.boards) {
    const id = x && cleanCode(x.id);
    if (!id || id === WORLD || !isMember(x.member) || boards.some(y => y.id === id)) return null;
    boards.push({ id, name: cleanBoardName(x.name) || id, member: x.member });
  }
  let daily = null;
  if (b.daily != null) {
    const d = b.daily;
    if (!d || !int(d.day, 1, 1e6) || !int(d.streak, 0, 1e5) || !int(d.longest, 0, 1e5)
        || !int(d.score, 0, 1e6) || !int(d.total, 0, 1e6)) return null;
    daily = { day: d.day, streak: d.streak, longest: Math.max(d.longest, d.streak), score: d.score, total: d.total };
  }
  return { v: 1, name: cleanName(b.name), world: b.world, boards, daily };
}

// The arriving identity takes over this device's World token and name. Its
// boards come first; a board only this device was on stays, with its own
// member. The newer Daily state wins, and the longest streak is the larger.
export function adoptIdentity(boards, daily, bundle, todayNum, localToday) {
  const list = bundle.boards.slice();
  for (const b of boards.list || []) if (!list.some(x => x.id === b.id) && list.length < BUNDLE_BOARDS_MAX) list.push(b);
  const nextBoards = { ...boards, name: bundle.name || boards.name || '', world: bundle.world, list };
  const d = daily || {};
  let nextDaily = { ...d };
  if (bundle.daily) {
    const theirs = toLocalDay(bundle.daily.day, todayNum, localToday);
    if (!Number.isInteger(d.lastDay) || theirs > d.lastDay) {
      nextDaily = { lastDay: theirs, streak: bundle.daily.streak, longestStreak: 0,
                    lastScore: bundle.daily.score, lastTotal: bundle.daily.total };
    }
    nextDaily.longestStreak = Math.max(d.longestStreak || 0, bundle.daily.longest, nextDaily.streak || 0);
  }
  return { boards: nextBoards, daily: nextDaily };
}

// Dailies this World token posted, from the server, oldest first or not:
// [{ day, score, total }]. Any newer than the device's last Daily are taken
// in as if played here, so the streak carries on across devices.
export function mergeServerDays(daily, days, todayNum, localToday) {
  const d = { ...(daily || {}) };
  const later = (days || [])
    .filter(x => x && int(x.day, 1, 1e6) && x.day <= todayNum)
    .map(x => ({ ...x, local: toLocalDay(x.day, todayNum, localToday) }))
    .filter(x => !Number.isInteger(d.lastDay) || x.local > d.lastDay)
    .sort((a, b) => a.local - b.local);
  if (!later.length) return { daily: d, changed: false };
  for (const x of later) {
    d.streak = Number.isInteger(d.lastDay) && d.lastDay === x.local - 1 ? (d.streak || 0) + 1 : 1;
    d.lastDay = x.local;
    d.lastScore = x.score;
    d.lastTotal = x.total;
    d.longestStreak = Math.max(d.longestStreak || 0, d.streak);
  }
  return { daily: d, changed: true };
}

// The member token a player uses on a board they join from now on: derived
// from the World token, so every linked device joins as the same member and
// the board keeps one row. Same shape as a random member (isMember).
export async function deriveMember(world, boardId, subtle = globalThis.crypto.subtle) {
  const buf = await subtle.digest('SHA-256', new TextEncoder().encode(`gr-member:${world}:${boardId}`));
  const bytes = new Uint8Array(buf);
  let s = String.fromCharCode(97 + (bytes[0] % 26));
  for (let i = 1; s.length < 16; i++) s += (bytes[i] % 36).toString(36);
  return s;
}

export async function sha256Hex(text, subtle = globalThis.crypto.subtle) {
  const buf = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Who this device plays as, for the name tag in the header. A device that
// has never posted a Daily, joined a board or been linked is `fresh`: it
// can't tell a new player from a returning one on a new browser, so it asks.
// Without a chosen name, a device that has posted shows its World handle
// (the animal), which is also how it appears on the World board.
export function whoIs(boards, daily, localToday) {
  const b = boards || {}, d = daily || {};
  const list = Array.isArray(b.list) ? b.list : [];
  const name = typeof b.name === 'string' ? b.name : '';
  const played = Number.isInteger(d.lastDay);
  const fresh = !name && !b.world && !list.length && !played;
  const alive = played && localToday - d.lastDay <= 1;
  return {
    fresh,
    named: !!name,
    name: name || (b.world ? handleFor(b.world) : ''),
    streak: alive ? (d.streak || 0) : 0,
    best: d.longestStreak || 0,
    playedToday: played && d.lastDay === localToday,
    boards: list.map(x => ({ id: x.id, name: String(x.name || '') })),
  };
}
