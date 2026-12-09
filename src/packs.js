// Content packs for Pin Drop, and class codes. Mirrored inline in play.html
// ("Mirror of src/packs.js"): edit one, edit both.
//
// A pack is a list of places that aren't the 200 countries. The first is
// Canada (canada.json, built by scripts/build-canada.mjs): provinces and
// territories, cities, and lakes and seas, for a grade 9 class. Packs never
// touch the country list, the Daily or its seeding.
//
// A class code is a friend board plus a pack set, in a link a teacher hands
// out: ?class=K7QWXM.prov. Everyone who opens it gets the same ten places
// that day, dealt from the board id, the set and the Daily number, and posts
// to that board only. No accounts: a student types a name, and the board
// stores that name and the score.

import { seededShuffle } from './core.js';

export const PACK_SETS = ['prov', 'city', 'water', 'mix'];
// Board kinds, 2-8 lowercase letters or digits (worker/boards.js cleanKind).
export const PACK_KIND = { prov: 'caprov', city: 'cacity', water: 'cawater', mix: 'camix' };
export const PACK_ROUNDS = 10;

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// "K7QWXM.prov" (or a whole link containing it) → { id, set }, else null.
export function parseClassParam(raw) {
  let s = String(raw || '').trim();
  const m = s.match(/[?&]class=([^&#\s]+)/i);
  if (m) s = m[1];
  const [code, set] = decodeURIComponent(s).split(/[.\-_ ]/);
  const id = String(code || '').toUpperCase();
  if (id.length !== 6 || [...id].some(ch => !CODE_ALPHABET.includes(ch))) return null;
  const st = String(set || 'mix').toLowerCase();
  return PACK_SETS.includes(st) ? { id, set: st } : null;
}

export function classLink(base, id, set) {
  return `${base}?class=${id}.${set}`;
}

// FNV-1a over "id.set.day": a class gets new places each day, two classes
// on the same day get different ones, and every student in one class gets
// the same ten.
export function classSeed(id, set, day) {
  const s = `${id}.${set}.${day}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h >>> 0;
}

// The places a set draws from, in pack order (the seed depends on it).
export function packPool(pack, set) {
  if (set === 'mix') return [...pack.prov, ...pack.city, ...pack.water];
  return pack[set] || [];
}

export function packDeal(pack, set, seed, n = PACK_ROUNDS) {
  return seededShuffle(packPool(pack, set), seed).slice(0, n);
}
