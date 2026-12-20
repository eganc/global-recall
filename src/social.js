// The daily Bluesky post (@globalrecall.app). The Worker's cron posts once a
// day at 13:00 UTC; worker/social.js does the posting, this file decides what
// it says.
//
// Spoilers: the post names today's FIRST country, which the home page shows
// anyone anyway, and YESTERDAY's ten, never the rest of today's. The Daily follows
// each player's local date, which runs from UTC-12 to UTC+14, so yesterday's
// UTC Daily is still being played somewhere until 12:00 UTC. Posting at 13:00
// UTC means nobody can still be on it.

import { getDailyNumber, getDailySetFor } from './core.js';
import { COUNTRY_NAMES } from './countries.js';

export const POST_HOUR_UTC = 13;
export const MAX_GRAPHEMES = 300; // Bluesky's limit for a post's text

export function graphemes(s) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    return [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].length;
  }
  return [...s].length;
}

// "A, B and C"
export function listJoin(names) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// The ten for Daily #num, by canonical name, in question order.
export function dailyNames(num) {
  return getDailySetFor(COUNTRY_NAMES.map(canonical => ({ canonical })), num).map(c => c.canonical);
}

const PREFIX = '📍 Daily #';
export const SITE_HOST = 'globalrecall.app';
export const HASHTAGS = ['geography', 'dailygame'];

// The post: today's first question as the hook, yesterday's ten as the
// answer key. Naming today's first country spoils nothing: the home page
// already shows that question to anyone who opens the site (homeLive).
// Drops the "How many..." line if a long set of names would push it past
// the limit. The link lives in the card (worker/social.js), not the text.
export function dailyPostText(day, first, yesterday) {
  const head = `${PREFIX}${day} starts with ${first}. Can you find it?`;
  const tags = HASHTAGS.map(t => `#${t}`).join(' ');
  const list = `Yesterday's ten were ${listJoin(yesterday)}.`;
  const full = `${head}\n\n${list} How many could you have pinned?\n\n${tags}`;
  return graphemes(full) <= MAX_GRAPHEMES ? full : `${head}\n\n${list}\n\n${tags}`;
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

// The post for the UTC day of `now`.
export function dailyPostFor(now = Date.now()) {
  const day = getDailyNumber(now);
  return { day, text: dailyPostText(day, dailyNames(day)[0], dailyNames(day - 1)) };
}

// The next post the cron will make after `now`: today's if 13:00 UTC hasn't
// passed yet, otherwise tomorrow's. For the preview at /api/social.
export function nextPostTime(now = Date.now()) {
  const d = new Date(now);
  const at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), POST_HOUR_UTC);
  return now < at ? at : at + 86400000;
}
