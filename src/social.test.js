import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { COUNTRY_NAMES } from './countries.js';
import { getDailySetFor, getDailyNumber } from './core.js';
import { dailyNames, dailyPostText, dailyPostFor, postedDayOf, nextPostTime,
         graphemes, MAX_GRAPHEMES, postFacets, yesterdayStats } from './social.js';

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
  it('is about today: its first country and nothing else from today or yesterday', () => {
    const now = Date.UTC(2026, 11, 21, 13); // Daily #224
    const { day, text } = dailyPostFor(now);
    expect(day).toBe(224);
    expect(text).toBe(
      "📍 Daily #224 starts with South Korea. Can you find it?\n\n" +
      "Ten countries today, the same ten for everyone. One pin each: 50 for the right country, up to 50 more for landing near its capital.\n\n" +
      "#geography #dailygame");
    expect(dailyNames(224)[0]).toBe('South Korea');
    for (const name of [...dailyNames(224).slice(1), ...dailyNames(223)]) {
      if (name !== 'South Korea') expect(text).not.toContain(name);
    }
  });

  it('stays under Bluesky\'s 300 for every day of the next two years, in every tier', () => {
    const longest = [...COUNTRY_NAMES].sort((a, b) => b.length - a.length);
    const worst = { n: 12345, top: 1000, avg: 999,
      hardest: { name: longest[0], avg: 1, found: 100 }, easiest: { name: longest[1], avg: 99, found: 100 } };
    for (let n = 2; n < 222 + 730; n++) {
      for (const stats of [null, { ...worst, n: 3 }, worst]) {
        expect(graphemes(dailyPostText(n, dailyNames(n)[0], stats))).toBeLessThanOrEqual(MAX_GRAPHEMES);
      }
    }
  });

  it('tags the hashtags and links the site, counting the pin emoji in bytes', () => {
    const text = dailyPostText(222, 'Chad') + '\n\nglobalrecall.app';
    const bytes = new TextEncoder().encode(text);
    const at = f => new TextDecoder().decode(bytes.slice(f.index.byteStart, f.index.byteEnd));
    const facets = postFacets(text);
    expect(facets.map(at)).toEqual(['#geography', '#dailygame', 'globalrecall.app']);
    expect(facets.map(f => f.features[0].tag || f.features[0].uri)).toEqual(['geography', 'dailygame', 'https://globalrecall.app/']);
    expect(postFacets('no tags, no link, Daily #222')).toEqual([]);
  });

  // Yesterday (#223) on the World board: pins in question order.
  const row = pins => ({ points: pins.reduce((a, b) => a + b, 0), pins: pins.join(',') });
  const y = dailyNames(223);

  it('says how the game works when nobody played yesterday', () => {
    expect(yesterdayStats([], y)).toBe(null);
    expect(dailyPostFor(Date.UTC(2026, 11, 21, 13), []).text).toContain('Ten countries today');
  });

  it('gives a few players the top score and the toughest and easiest pins, never a head count', () => {
    const rows = [row([100, 0, 50, 50, 50, 50, 50, 50, 50, 90]), row([80, 10, 50, 50, 50, 50, 50, 50, 50, 60])];
    const { stats, text } = dailyPostFor(Date.UTC(2026, 11, 21, 13), rows);
    expect(stats).toMatchObject({ n: 2, top: 540, hardest: { name: y[1] }, easiest: { name: y[0] } });
    expect(text).toContain(`Yesterday's top score was 540/1,000. Toughest pin: ${y[1]}. Easiest: ${y[0]}.`);
    expect(text).not.toMatch(/\b2 players|Ten countries today/);
  });

  it('leaves out hardest and easiest when every pin scored the same, or no pins were sent', () => {
    expect(yesterdayStats([row(Array(10).fill(70))], y)).toMatchObject({ hardest: null, easiest: null });
    expect(yesterdayStats([{ points: 640, pins: '' }], y)).toMatchObject({ n: 1, top: 640, hardest: null });
    expect(dailyPostText(224, 'Chad', yesterdayStats([{ points: 640, pins: '' }], y)))
      .toContain("Yesterday's top score was 640/1,000.\n");
  });

  it('gives the count, average and how many found the hardest and easiest from 25 players', () => {
    const rows = Array.from({ length: 30 }, (_, i) => row([i < 6 ? 60 : 10, 100, 50, 50, 50, 50, 50, 50, 50, 50]));
    const stats = yesterdayStats(rows, y);
    expect(stats).toMatchObject({ n: 30, hardest: { name: y[0], found: 20 }, easiest: { name: y[1], found: 100 } });
    expect(dailyPostText(224, 'Chad', stats)).toContain(
      `Yesterday 30 players averaged 520/1,000, top score 560. Hardest: ${y[0]}, found by 20%. Easiest: ${y[1]}, 100%.`);
  });

  it('reads the day back off a post', () => {
    expect(postedDayOf(dailyPostText(222, 'Chad'))).toBe(222);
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
  it('finds a shape for every country and asks the day\'s first question', async () => {
    const { shapesByName, mapSvg } = await import('../scripts/render-social-maps.mjs');
    const shapes = shapesByName();
    expect(COUNTRY_NAMES.filter(n => !shapes.map.has(n))).toEqual([]);
    const svg = mapSvg(224, dailyNames(224)[0], shapes, 'Space Grotesk');
    expect(svg).toContain('DAILY #224 · 1 OF 10');
    expect(svg).toContain('>SOUTH KOREA?</text>');
  });
});
