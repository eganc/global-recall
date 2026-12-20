// The daily Bluesky post (@globalrecall.app). The Worker's cron posts once a
// day at 13:00 UTC; worker/social.js does the posting, this file decides what
// it says.
//
// Spoilers: the post names only today's FIRST country, which the home page
// shows anyone anyway. 13:00 UTC is 8 AM in Toronto; it's also the first hour
// no time zone is still on yesterday's Daily, which matters if a post ever
// talks about yesterday's again.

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

// The ten for Daily #num, by canonical name, in question order.
export function dailyNames(num) {
  return getDailySetFor(COUNTRY_NAMES.map(canonical => ({ canonical })), num).map(c => c.canonical);
}

const PREFIX = '📍 Daily #';
export const SITE_HOST = 'globalrecall.app';
export const HASHTAGS = ['geography', 'dailygame'];

// The post is about today: its first question as the hook. Naming that
// country spoils nothing, since the home page already shows it to anyone who
// opens the site (homeLive). The rest of today's ten stay out, and so do
// yesterday's answers. The link lives in the card (worker/social.js).
export function dailyPostText(day, first) {
  const tags = HASHTAGS.map(t => `#${t}`).join(' ');
  return `${PREFIX}${day} starts with ${first}. Can you find it?\n\n` +
    'Ten countries today, the same ten for everyone. One pin each: 50 for the right country, ' +
    `up to 50 more for landing near its capital.\n\n${tags}`;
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
  return { day, text: dailyPostText(day, dailyNames(day)[0]) };
}

// The next post the cron will make after `now`: today's if 13:00 UTC hasn't
// passed yet, otherwise tomorrow's. For the preview at /api/social.
export function nextPostTime(now = Date.now()) {
  const d = new Date(now);
  const at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), POST_HOUR_UTC);
  return now < at ? at : at + 86400000;
}
