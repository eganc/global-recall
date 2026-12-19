// Core matching functions extracted from play.html for unit testing.
// The game itself still uses inline versions — keep these in sync.

export function norm(s) {
  return s.toLowerCase().trim()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[''`]/g, "'");
}

export function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  if (Math.abs(m - n) > 3) return 99;
  const dp = [];
  for (let i = 0; i <= m; i++) {
    dp[i] = [i];
    for (let j = 1; j <= n; j++) dp[i][j] = i === 0 ? j : 0;
  }
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = a[i-1] === b[j-1]
        ? dp[i-1][j-1]
        : 1 + Math.min(dp[i-1][j], dp[i][j-1], dp[i-1][j-1]);
  return dp[m][n];
}

export function fmt(s) {
  s = Math.round(Math.abs(s));
  const m = Math.floor(s / 60), sec = s % 60;
  return `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
}

export function buildCountries(RAW) {
  return RAW.map(([canonical, aliases]) => ({
    canonical, aliases, named: false, feat: null
  }));
}

// Deterministic Fisher-Yates shuffle using an LCG seeded by `seed`.
// The same seed always produces the same shuffle — that's how Daily Challenge
// gives every player the same 10 countries on a given UTC day.
export function seededShuffle(arr, seed) {
  const a = [...arr];
  let s = seed >>> 0;
  for (let i = a.length - 1; i > 0; i--) {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}

// ── Daily Challenge seeding ──────────────────────────────────────────────
// LOAD-BEARING: returning users walk a streak that depends on these being
// stable forever. The launch constant and the seed math must never change —
// changing either reseeds the daily set / renumbers the challenge and breaks
// every existing streak. Extracted here only so the algorithm is pinned by
// tests; the values are identical to the original inline implementation.

// Anchor date for "Daily #N" numbering. Locked. Do not touch.
export const DAILY_LAUNCH = Date.UTC(2026, 4, 12); // 2026-05-12 UTC

// Integer seed for a given calendar day, keyed on the UTC date so everyone
// worldwide gets the same set on the same UTC day (YYYYMMDD as a number).
export function getDailySeed(date = new Date()) {
  return (date.getUTCFullYear() * 10000 + (date.getUTCMonth() + 1) * 100 + date.getUTCDate()) >>> 0;
}

// 1-based day index since launch (Daily #1 on launch day), for the UTC date
// of `now`. The server's clock: it has no time zone of its own.
export function getDailyNumber(now = Date.now()) {
  return Math.max(1, Math.floor((now - DAILY_LAUNCH) / 86400000) + 1);
}

// The player's Daily. Since Dec 2026 the Daily turns over at the player's own
// midnight, like Wordle, so a family in Ontario playing on the same evening
// shares a board instead of splitting at 7 PM. Only "which date is today"
// moved from UTC to local: date -> number -> seed is the same mapping as
// before, so Daily #214 is still 2026-12-11 and the same ten everywhere.
// At any moment players' numbers span UTC-1..UTC+1 (UTC-12 to UTC+14).
function localDateAsUTC(now) {
  const d = new Date(now);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}
export function getLocalDailyNumber(now = Date.now()) {
  return getDailyNumber(localDateAsUTC(now));
}
export function getLocalDailySeed(now = Date.now()) {
  return getDailySeed(new Date(localDateAsUTC(now)));
}

// ── The day's ten ────────────────────────────────────────────────────────
// Up to Daily #221 the ten were seededShuffle(countries, YYYYMMDD).slice(0, 10).
// Consecutive dates are consecutive seeds, and that LCG's first few steps
// barely separate them, so the shuffle leaned hard on the top of the list:
// over the first year Argentina, Albania and Armenia each came up ~53 times
// against a fair 18, Yemen twice. Those days stay exactly as they were
// (boards and Footsteps links re-derive them), so the old path is kept.
//
// From DAILY_RESHUFFLE on, the Daily deals through the whole list: each
// cycle is one well-mixed shuffle of every country, cut into tens, so every
// country comes up exactly once per cycle (20 days at 200 countries).
export const DAILY_RESHUFFLE = 222; // Daily #222, 2026-12-19. Locked once live.

// murmur3's finaliser: spreads neighbouring integers across all 32 bits.
export function mix32(x) {
  x = x >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

// Fisher-Yates driven by mulberry32 (full-period, well mixed), using the
// high bits via a float rather than `% (i + 1)` on raw low bits.
export function fairShuffle(arr, seed) {
  const a = [...arr];
  let s = mix32(seed);
  for (let i = a.length - 1; i > 0; i--) {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    const j = Math.floor(r * (i + 1));
    const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}

// The ten for Daily #num, for any day past or future.
export function getDailySetFor(countries, num, n = 10) {
  num = Math.max(1, num | 0);
  if (num < DAILY_RESHUFFLE) {
    const seed = getDailySeed(new Date(DAILY_LAUNCH + (num - 1) * 86400000));
    return seededShuffle(countries, seed).slice(0, n);
  }
  const perCycle = Math.max(1, Math.floor(countries.length / n));
  const k = num - DAILY_RESHUFFLE;
  const cycle = Math.floor(k / perCycle), pos = k % perCycle;
  return fairShuffle(countries, cycle).slice(pos * n, pos * n + n);
}

// The Daily to offer once today's is done: the newest past day not played
// yet, back to Daily #1. `done` is a Set of Daily numbers. 0 when none left.
export function nextCatchUpDay(today, done) {
  for (let d = today - 1; d >= 1; d--) if (!done.has(d)) return d;
  return 0;
}

// The day's set for the UTC date of `date`.
export function getDailyCountries(countries, date = new Date(), n = 10) {
  return getDailySetFor(countries, getDailyNumber(date.getTime()), n);
}

export function findMatch(raw, countries) {
  const inp = norm(raw);
  if (inp.length < 3) return null;
  for (const c of countries) {
    if (c.named) continue;
    const names = [norm(c.canonical), ...c.aliases.map(norm)];
    for (const n of names) {
      if (n === inp) return c;
      if (n.length < 7) continue;
      if (inp.length < n.length) continue;
      if (inp.length > n.length + 1) continue;
      const dist = lev(inp, n);
      if (n.length >= 8  && dist === 1) return c;
      if (n.length >= 12 && dist === 2) return c;
    }
  }
  return null;
}
