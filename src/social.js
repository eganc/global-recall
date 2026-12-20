// The daily Bluesky post (@globalrecall.app). The Worker's cron posts once a
// day at 13:00 UTC; worker/social.js does the posting, this file decides what
// it says.
//
// Spoilers: of today's ten the post names only the FIRST country, which the
// home page shows anyone anyway. 13:00 UTC is 8 AM in Toronto; it's also the
// first hour no time zone is still on yesterday's Daily, so yesterday's stats
// (and the countries they name) are safe to post.

import { getDailyNumber, getDailySetFor } from './core.js';
import { COUNTRY_NAMES } from './countries.js';
import { pinTally, RIGHT_COUNTRY_PTS } from './boards.js';

export const POST_HOUR_UTC = 13;
export const MAX_GRAPHEMES = 300; // Bluesky's limit for a post's text

export function graphemes(s) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    return [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].length;
  }
  return [...s].length;
}

// The ten for Daily #num, by canonical name, in question order.
export function dailyNames(num) {
  return getDailySetFor(COUNTRY_NAMES.map(canonical => ({ canonical })), num).map(c => c.canonical);
}

const PREFIX = '📍 Daily #';
export const SITE_HOST = 'globalrecall.app';
export const HASHTAGS = ['geography', 'dailygame'];

// Yesterday's World board, boiled down for the post. rows are its pin100
// rows for that day ({ points, pins }); names its ten in question order.
// Null when nobody played. Only totals and per-question averages: never
// anything that singles one player out beyond the top score, which the
// World board shows anyway.
export const FULL_STATS_PLAYERS = 25;
export function yesterdayStats(rows, names) {
  const list = (rows || []).filter(r => Number.isFinite(r.points));
  if (!list.length) return null;
  const n = list.length;
  const top = Math.max(...list.map(r => r.points));
  const avg = Math.round(list.reduce((a, r) => a + r.points, 0) / n);
  const t = pinTally(list.map(r => r.pins));
  let hardest = null, easiest = null;
  if (t.n) {
    const qs = names.map((name, i) => ({ name, avg: t.avg[i], found: Math.round(100 * (t.right[i] || 0) / t.n) }))
      .filter(q => Number.isFinite(q.avg));
    const byAvg = [...qs].sort((a, b) => a.avg - b.avg);
    if (byAvg.length && byAvg[0].avg < byAvg[byAvg.length - 1].avg) {
      hardest = byAvg[0];
      easiest = byAvg[byAvg.length - 1];
    }
  }
  return { n, top, avg, hardest, easiest };
}

const thousands = x => String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

// The middle of the post, in three tiers:
//   nobody played yesterday  how today's game works
//   1 to 24 players          the top score, toughest and easiest pin, no head count
//                            (a "3 players" reads thin in public)
//   25 or more               the count, the average, hardest and easiest
function middle(stats, short) {
  if (!stats) {
    return 'Ten countries today, the same ten for everyone. One pin each: 50 for the right country, ' +
      'up to 50 more for landing near its capital.';
  }
  const { n, top, avg, hardest, easiest } = stats;
  if (n < FULL_STATS_PLAYERS) {
    let s = `Yesterday's top score was ${thousands(top)}/1,000.`;
    if (hardest) s += ` Toughest pin: ${hardest.name}.`;
    if (easiest && !short) s += ` Easiest: ${easiest.name}.`;
    return s;
  }
  let s = `Yesterday ${thousands(n)} players averaged ${thousands(avg)}/1,000, top score ${thousands(top)}.`;
  if (hardest) s += ` Hardest: ${hardest.name}, found by ${hardest.found}%.`;
  if (easiest && !short) s += ` Easiest: ${easiest.name}, ${easiest.found}%.`;
  return s;
}

// The post leads with today's first question as the hook. Naming that
// country spoils nothing, since the home page already shows it to anyone who
// opens the site (homeLive). The rest of today's ten stay out. Yesterday's
// stats (above) may name yesterday's countries: by 13:00 UTC that Daily is
// over everywhere. The link lives in the card (worker/social.js).
export function dailyPostText(day, first, stats = null) {
  const tags = HASHTAGS.map(t => `#${t}`).join(' ');
  const build = short => `${PREFIX}${day} starts with ${first}. Can you find it?\n\n${middle(stats, short)}\n\n${tags}`;
  const text = build(false);
  return graphemes(text) <= MAX_GRAPHEMES ? text : build(true);
}

// Bluesky only links a URL or indexes a hashtag if the post says where it
// is, in UTF-8 byte offsets (the 📍 is four bytes).
export function postFacets(text) {
  const enc = new TextEncoder();
  const span = (at, len) => {
    const byteStart = enc.encode(text.slice(0, at)).length;
    return { byteStart, byteEnd: byteStart + enc.encode(text.substr(at, len)).length };
  };
  const out = [];
  for (const m of text.matchAll(/(^|\s)#([a-z]+)\b/g)) {
    const at = m.index + m[1].length;
    out.push({ index: span(at, m[2].length + 1), features: [{ $type: 'app.bsky.richtext.facet#tag', tag: m[2] }] });
  }
  const at = text.lastIndexOf(SITE_HOST);
  if (at >= 0) out.push({ index: span(at, SITE_HOST.length), features: [{ $type: 'app.bsky.richtext.facet#link', uri: `https://${SITE_HOST}/` }] });
  return out;
}

// The day a post we made is about, from its text, or null. The cron uses it
// to avoid posting the same day twice if it ever fires twice. Matches the
// first wording ("Daily #222 is up.") too.
export function postedDayOf(text) {
  const m = /^📍 Daily #(\d+) /u.exec(String(text || ''));
  return m ? Number(m[1]) : null;
}

// The post for the UTC day of `now`. yesterdayRows: yesterday's World
// board rows (see yesterdayStats), or nothing for the no-stats post.
export function dailyPostFor(now = Date.now(), yesterdayRows = null) {
  const day = getDailyNumber(now);
  const stats = yesterdayStats(yesterdayRows, dailyNames(day - 1));
  return { day, stats, text: dailyPostText(day, dailyNames(day)[0], stats) };
}

// The next post the cron will make after `now`: today's if 13:00 UTC hasn't
// passed yet, otherwise tomorrow's. For the preview at /api/social.
export function nextPostTime(now = Date.now()) {
  const d = new Date(now);
  const at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), POST_HOUR_UTC);
  return now < at ? at : at + 86400000;
}
