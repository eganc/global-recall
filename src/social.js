// The daily Bluesky post (@globalrecall.app). The Worker's cron posts once a
// day at 13:00 UTC; worker/social.js does the posting, this file decides what
// it says.
//
// Spoilers: the post names YESTERDAY's ten, never today's. The Daily follows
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
const LINK_LINE = `Play at ${SITE_HOST}`;

// Format A: today's number, yesterday's ten, a link. Drops the rules line if
// a long set of names would push it past the limit.
export function dailyPostText(day, yesterday) {
  const head = `${PREFIX}${day} is up.`;
  const rules = 'Ten countries, one pin each, 100 points a pin.';
  const tail = `Yesterday's ten were ${listJoin(yesterday)}. How many could you have pinned?`;
  const full = `${head} ${rules}\n\n${tail}\n\n${LINK_LINE}`;
  return graphemes(full) <= MAX_GRAPHEMES ? full : `${head}\n\n${tail}\n\n${LINK_LINE}`;
}

// Bluesky only makes a link clickable if the post says where it is, in UTF-8
// byte offsets (the 📍 is four bytes).
export function linkFacets(text) {
  const at = text.lastIndexOf(SITE_HOST);
  if (at < 0) return [];
  const enc = new TextEncoder();
  const byteStart = enc.encode(text.slice(0, at)).length;
  return [{
    index: { byteStart, byteEnd: byteStart + enc.encode(SITE_HOST).length },
    features: [{ $type: 'app.bsky.richtext.facet#link', uri: `https://${SITE_HOST}/` }],
  }];
}

// Alt text for the map (scripts/render-social-maps.mjs draws it).
export function mapAltText(setDay, names) {
  return `World map of Daily #${setDay}'s ten countries, numbered in order: ${names.map((n, i) => `${i + 1} ${n}`).join(', ')}.`;
}

// The day a post we made is about, from its text, or null. The cron uses it
// to avoid posting the same day twice if it ever fires twice.
export function postedDayOf(text) {
  const m = /^📍 Daily #(\d+) is up\./u.exec(String(text || ''));
  return m ? Number(m[1]) : null;
}

// The post for the UTC day of `now`.
export function dailyPostFor(now = Date.now()) {
  const day = getDailyNumber(now);
  const names = dailyNames(day - 1);
  return { day, names, text: dailyPostText(day, names) };
}

// The next post the cron will make after `now`: today's if 13:00 UTC hasn't
// passed yet, otherwise tomorrow's. For the preview at /api/social.
export function nextPostTime(now = Date.now()) {
  const d = new Date(now);
  const at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), POST_HOUR_UTC);
  return now < at ? at : at + 86400000;
}
