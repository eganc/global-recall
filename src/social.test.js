import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { COUNTRY_NAMES } from './countries.js';
import { getDailySetFor, getDailyNumber } from './core.js';
import { listJoin, dailyNames, dailyPostText, dailyPostFor, postedDayOf, nextPostTime,
         graphemes, MAX_GRAPHEMES, postFacets } from './social.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const HTML = readFileSync(join(__dirname, '..', 'play.html'), 'utf8');
const RAW = eval(HTML.match(/const RAW = (\[[\s\S]*?\n\]);/)[1]);

describe('COUNTRY_NAMES', () => {
  it('is RAW\'s canonical names in RAW\'s order (the Daily deals from this order)', () => {
    expect(COUNTRY_NAMES).toEqual(RAW.map(([c]) => c));
  });
  it('gives the Worker the same ten the game deals', () => {
    const game = RAW.map(([canonical, aliases]) => ({ canonical, aliases }));
    for (const n of [1, 200, 221, 222, 223, 241, 242, 400]) {
      expect(dailyNames(n)).toEqual(getDailySetFor(game, n).map(c => c.canonical));
    }
  });
});

describe('daily post text', () => {
  it('joins names the way people write them', () => {
    expect(listJoin(['A'])).toBe('A');
    expect(listJoin(['A', 'B'])).toBe('A and B');
    expect(listJoin(['A', 'B', 'C'])).toBe('A, B and C');
  });

  it('leads with today\'s first country, then yesterday\'s ten, and no more of today\'s', () => {
    const now = Date.UTC(2026, 11, 19, 13); // Daily #222
    const { day, text } = dailyPostFor(now);
    expect(day).toBe(222);
    expect(text).toBe(
      "📍 Daily #222 starts with Trinidad and Tobago. Can you find it?\n\n" +
      "Yesterday's ten were Czech Republic, Laos, Malawi, Slovakia, Haiti, Cameroon, Lebanon, Bahrain, Brunei and Burkina Faso. How many could you have pinned?\n\n" +
      "#geography #dailygame");
    expect(dailyNames(222)[0]).toBe('Trinidad and Tobago');
    for (const name of dailyNames(222).slice(1)) {
      if (!dailyNames(221).includes(name)) expect(text).not.toContain(name);
    }
  });

  it('stays under Bluesky\'s 300 for every day of the next two years', () => {
    for (let n = 2; n < 222 + 730; n++) {
      expect(graphemes(dailyPostText(n, dailyNames(n)[0], dailyNames(n - 1)))).toBeLessThanOrEqual(MAX_GRAPHEMES);
    }
  });

  it('drops the "How many" line when the names run long', () => {
    const long = Array(9).fill('Saint Vincent and the Grenadines');
    const text = dailyPostText(300, 'Chad', long);
    expect(text.startsWith('📍 Daily #300 starts with Chad. Can you find it?\n\n')).toBe(true);
    expect(text).not.toContain('How many');
    expect(text.endsWith('#geography #dailygame')).toBe(true);
  });

  it('tags the hashtags and links the site, counting the pin emoji in bytes', () => {
    const text = dailyPostText(222, 'Chad', dailyNames(221)) + '\n\nglobalrecall.app';
    const bytes = new TextEncoder().encode(text);
    const at = f => new TextDecoder().decode(bytes.slice(f.index.byteStart, f.index.byteEnd));
    const facets = postFacets(text);
    expect(facets.map(at)).toEqual(['#geography', '#dailygame', 'globalrecall.app']);
    expect(facets.map(f => f.features[0].tag || f.features[0].uri)).toEqual(['geography', 'dailygame', 'https://globalrecall.app/']);
    expect(postFacets('no tags, no link, Daily #222')).toEqual([]);
  });

  it('reads the day back off a post', () => {
    expect(postedDayOf(dailyPostText(222, 'Chad', dailyNames(221)))).toBe(222);
    expect(postedDayOf('📍 Daily #222 is up. Ten countries, one pin each.')).toBe(222); // the first wording
    expect(postedDayOf('Hello')).toBe(null);
    expect(postedDayOf(undefined)).toBe(null);
  });
});

describe('post time', () => {
  it('goes out at 13:00 UTC, when no time zone is still on yesterday', () => {
    const at = Date.UTC(2026, 11, 19, 13);
    // UTC-12 is the last place to leave a date: at 13:00 UTC it is already
    // 01:00 on the same date there, so its Daily is today's, not yesterday's.
    expect(getDailyNumber(at - 12 * 3600000)).toBe(getDailyNumber(at));
    expect(nextPostTime(Date.UTC(2026, 11, 19, 12, 59))).toBe(at);
    expect(nextPostTime(at)).toBe(at + 86400000);
  });
});

describe('the post map (scripts/render-social-maps.mjs)', () => {
  it('finds a shape for every country and numbers all ten', async () => {
    const { shapesByName, mapSvg } = await import('../scripts/render-social-maps.mjs');
    const shapes = shapesByName();
    expect(COUNTRY_NAMES.filter(n => !shapes.map.has(n))).toEqual([]);
    const svg = mapSvg(221, dailyNames(221), shapes, 'Space Grotesk');
    expect(svg).toContain("DAILY #221 · YESTERDAY'S TEN");
    for (let i = 1; i <= 10; i++) expect(svg).toContain(`>${i}</text>`);
  });
});
