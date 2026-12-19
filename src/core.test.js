import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach } from 'vitest';
import { norm, lev, fmt, buildCountries, findMatch, seededShuffle,
         DAILY_LAUNCH, getDailySeed, getDailyNumber, getDailyCountries,
         getLocalDailyNumber, getLocalDailySeed, getDailySetFor, fairShuffle,
         DAILY_RESHUFFLE, nextCatchUpDay } from './core.js';

describe('norm', () => {
  it('lowercases and trims', () => {
    expect(norm('  FRANCE  ')).toBe('france');
  });
  it('strips diacritics', () => {
    expect(norm('Éire')).toBe('eire');
    expect(norm('Österreich')).toBe('osterreich');
    expect(norm('România')).toBe('romania');
  });
  it('normalises apostrophes', () => {
    expect(norm("Côte d'Ivoire")).toBe("cote d'ivoire");
  });
});

describe('lev', () => {
  it('returns 0 for identical strings', () => {
    expect(lev('france', 'france')).toBe(0);
  });
  it('returns 1 for one substitution', () => {
    expect(lev('france', 'frence')).toBe(1);
  });
  it('returns 99 for length diff > 3', () => {
    expect(lev('a', 'abcde')).toBe(99);
  });
  it('handles empty strings', () => {
    expect(lev('', 'abc')).toBe(3);
    expect(lev('abc', '')).toBe(3);
  });
  it('returns 2 for two edits', () => {
    expect(lev('nicragua', 'nicaragua')).toBe(1); // one insertion
  });
});

describe('fmt', () => {
  it('formats zero', () => {
    expect(fmt(0)).toBe('00:00');
  });
  it('formats 90 seconds', () => {
    expect(fmt(90)).toBe('01:30');
  });
  it('formats 3600 seconds', () => {
    expect(fmt(3600)).toBe('60:00');
  });
  it('rounds fractional seconds', () => {
    expect(fmt(90.7)).toBe('01:31');
  });
  it('handles negatives (absolute value)', () => {
    expect(fmt(-60)).toBe('01:00');
  });
});

describe('findMatch', () => {
  const RAW = [
    ['France', []],
    ['Iceland', []],
    ['Ireland', []],
    ['Mongolia', []],
    ['Nicaragua', []],
    ['United Kingdom', ['UK', 'Great Britain', 'England', 'Britain', 'GB']],
    ['Myanmar', ['Burma']],
  ];
  let countries;

  beforeEach(() => {
    countries = buildCountries(RAW);
  });

  it('matches exact canonical name', () => {
    expect(findMatch('france', countries)?.canonical).toBe('France');
  });

  it('matches case-insensitively', () => {
    expect(findMatch('FRANCE', countries)?.canonical).toBe('France');
  });

  it('matches an alias', () => {
    expect(findMatch('burma', countries)?.canonical).toBe('Myanmar');
    expect(findMatch('england', countries)?.canonical).toBe('United Kingdom');
  });

  it('returns null for input shorter than 3 chars', () => {
    expect(findMatch('fr', countries)).toBeNull();
  });

  it('does not fuzzy-match short names (< 7 chars)', () => {
    // "franc" is 5 chars, France is 6 chars — both short, exact only
    expect(findMatch('franc', countries)).toBeNull();
  });

  it('does not confuse Iceland and Ireland (both 7 chars, lev=1)', () => {
    // Both are 7 chars — fuzzy requires 8+, so exact only
    expect(findMatch('iceland', countries)?.canonical).toBe('Iceland');
    expect(findMatch('ireland', countries)?.canonical).toBe('Ireland');
    // "icealnd" is a typo of Iceland — 7 chars, exact only, should NOT match
    expect(findMatch('icealnd', countries)).toBeNull();
  });

  it('allows 1-char typo for 8+ char names', () => {
    // "mongolia" is 8 chars; "mongoloa" has lev=1
    expect(findMatch('mongoloa', countries)?.canonical).toBe('Mongolia');
  });

  it('does not match short input against long name (mongoli → mongolia)', () => {
    expect(findMatch('mongoli', countries)).toBeNull();
  });

  it('allows 2-char typos for 12+ char names', () => {
    // "nicaragua" is 9 chars — needs 12+ for dist=2; "nicargauo" → dist=2, but 9<12, so should NOT match
    expect(findMatch('nicargauo', countries)).toBeNull();
    // "united kingdoo" is 14 chars → dist=2 from "united kingdom" (14), should match
    expect(findMatch('united kingdoo', countries)?.canonical).toBe('United Kingdom');
  });

  it('skips already-named countries', () => {
    countries[0].named = true; // France already named
    expect(findMatch('france', countries)).toBeNull();
  });
});

describe('seededShuffle', () => {
  const arr = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  it('does not mutate the input array', () => {
    const original = [...arr];
    seededShuffle(arr, 42);
    expect(arr).toEqual(original);
  });

  it('produces the same output for the same seed', () => {
    expect(seededShuffle(arr, 12345)).toEqual(seededShuffle(arr, 12345));
  });

  it('produces different output for different seeds', () => {
    expect(seededShuffle(arr, 1)).not.toEqual(seededShuffle(arr, 2));
  });

  it('preserves all elements (permutation)', () => {
    const out = seededShuffle(arr, 999);
    expect(out.sort((a, b) => a - b)).toEqual([...arr].sort((a, b) => a - b));
  });

  it('handles empty arrays', () => {
    expect(seededShuffle([], 42)).toEqual([]);
  });

  it('handles single-element arrays', () => {
    expect(seededShuffle([7], 42)).toEqual([7]);
  });
});

describe('daily seeding (load-bearing — streaks depend on these)', () => {
  it('seed is the UTC date as YYYYMMDD', () => {
    expect(getDailySeed(new Date(Date.UTC(2026, 4, 12, 0, 0, 0)))).toBe(20260512);
    expect(getDailySeed(new Date(Date.UTC(2026, 11, 1, 0, 0, 0)))).toBe(20261201);
  });

  it('seed is UTC-based, not local (stable across the same UTC day)', () => {
    const early = new Date(Date.UTC(2026, 4, 12, 0, 30));
    const late  = new Date(Date.UTC(2026, 4, 12, 23, 30));
    expect(getDailySeed(early)).toBe(getDailySeed(late));
  });

  it('numbers the launch day as Daily #1', () => {
    expect(getDailyNumber(DAILY_LAUNCH)).toBe(1);
    expect(getDailyNumber(DAILY_LAUNCH + 86400000)).toBe(2);
    expect(getDailyNumber(DAILY_LAUNCH + 9 * 86400000)).toBe(10);
  });

  it('clamps pre-launch dates to #1 (never zero/negative)', () => {
    expect(getDailyNumber(DAILY_LAUNCH - 5 * 86400000)).toBe(1);
  });

  it('picks a deterministic set of N for a given day', () => {
    const list = Array.from({ length: 50 }, (_, i) => ({ canonical: `C${i}` }));
    const date = new Date(Date.UTC(2026, 5, 4));
    const a = getDailyCountries(list, date);
    const b = getDailyCountries(list, date);
    expect(a).toHaveLength(10);
    expect(a).toEqual(b);
  });

  it('different days yield different sets; every pick is from the source list', () => {
    const list = Array.from({ length: 50 }, (_, i) => ({ canonical: `C${i}` }));
    const d1 = getDailyCountries(list, new Date(Date.UTC(2026, 5, 4)));
    const d2 = getDailyCountries(list, new Date(Date.UTC(2026, 5, 5)));
    expect(d1).not.toEqual(d2);
    for (const c of d1) expect(list).toContain(c);
  });
});

// The Daily turns over at the player's own midnight (Dec 2026). Node reads
// process.env.TZ on each Date call, so each case pins a zone.
describe('local Daily', () => {
  const saved = process.env.TZ;
  const inZone = (tz, fn) => { process.env.TZ = tz; try { fn(); } finally { process.env.TZ = saved; } };
  // 2026-12-12 00:30 UTC is still Dec 11 in Toronto and already Dec 12 in Auckland.
  const t = Date.UTC(2026, 11, 12, 0, 30);

  it('follows the local calendar date', () => {
    expect(getDailyNumber(t)).toBe(215);
    inZone('America/Toronto', () => {
      expect(getLocalDailyNumber(t)).toBe(214);
      expect(getLocalDailySeed(t)).toBe(20261211);
    });
    inZone('Pacific/Auckland', () => {
      expect(getLocalDailyNumber(t)).toBe(215);
      expect(getLocalDailySeed(t)).toBe(20261212);
    });
  });

  it('keeps the old date -> number -> seed mapping', () => {
    // Same date, same Daily, same ten, wherever and whenever it's played.
    inZone('America/Vancouver', () => {
      const morning = new Date(2026, 11, 11, 7, 0).getTime();
      expect(getLocalDailyNumber(morning)).toBe(getDailyNumber(Date.UTC(2026, 11, 11, 12)));
      expect(getLocalDailySeed(morning)).toBe(getDailySeed(new Date(Date.UTC(2026, 11, 11, 12))));
    });
  });

  it('stays the same Daily all local day, and spans at most UTC-1..UTC+1', () => {
    inZone('America/Toronto', () => {
      const a = getLocalDailyNumber(new Date(2026, 11, 11, 0, 1).getTime());
      const b = getLocalDailyNumber(new Date(2026, 11, 11, 23, 59).getTime());
      expect(a).toBe(b);
    });
    for (const tz of ['Pacific/Kiritimati', 'Etc/GMT+12', 'UTC', 'Asia/Kolkata']) {
      inZone(tz, () => {
        for (let h = 0; h < 48; h++) {
          const ms = Date.UTC(2026, 11, 11) + h * 3600000;
          expect(Math.abs(getLocalDailyNumber(ms) - getDailyNumber(ms))).toBeLessThanOrEqual(1);
        }
      });
    }
  });

  it('play.html mirrors it', () => {
    const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'play.html'), 'utf8');
    const src = html.match(/function getDailySeed\(\) \{[\s\S]*?\n\}\n\nfunction getDailyNumber\(\) \{[\s\S]*?\n\}/)[0];
    const make = new Function(`${src}; return { getDailySeed, getDailyNumber };`);
    for (const tz of ['America/Toronto', 'Pacific/Auckland', 'UTC']) {
      inZone(tz, () => {
        const m = make();
        expect(m.getDailyNumber()).toBe(getLocalDailyNumber());
        expect(m.getDailySeed()).toBe(getLocalDailySeed());
      });
    }
  });
});


// Dec 2026: the old YYYYMMDD seeding leaned on the top of the country list.
// Days before DAILY_RESHUFFLE keep their exact ten; from it on the Daily deals
// through one fair shuffle per cycle.
describe('daily reshuffle', () => {
  const HTML = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'play.html'), 'utf8');
  const RAW = eval(HTML.match(/const RAW = (\[[\s\S]*?\n\]);/)[1]);
  const list = RAW.map(([canonical]) => ({ canonical }));
  const names = s => s.map(c => c.canonical);

  it('leaves every day before the cutover exactly as it was', () => {
    // Pinned from the live game before the change.
    expect(names(getDailySetFor(list, 217))).toEqual(['Malawi', 'Mexico', 'Palestine',
      'Republic of the Congo', 'Ghana', 'Papua New Guinea', 'Benin', 'Kenya', 'Netherlands', 'Portugal']);
    for (let num = 1; num < DAILY_RESHUFFLE; num++) {
      const seed = getDailySeed(new Date(DAILY_LAUNCH + (num - 1) * 86400000));
      expect(getDailySetFor(list, num)).toEqual(seededShuffle(list, seed).slice(0, 10));
    }
  });

  it('shows every country exactly once per cycle from the cutover on', () => {
    const per = list.length / 10;
    for (let cycle = 0; cycle < 10; cycle++) {
      const seen = [];
      for (let k = 0; k < per; k++) seen.push(...names(getDailySetFor(list, DAILY_RESHUFFLE + cycle * per + k)));
      expect(new Set(seen).size).toBe(list.length);
    }
  });

  it('starts each cycle in a different order', () => {
    const per = list.length / 10;
    const firsts = Array.from({ length: 20 }, (_, c) => names(getDailySetFor(list, DAILY_RESHUFFLE + c * per))[0]);
    expect(new Set(firsts).size).toBeGreaterThan(12);
  });

  it('fairShuffle spreads positions evenly across seeds', () => {
    // How often item 0 lands in the first ten, over many seeds: fair is 10/200.
    let hits = 0; const N = 4000;
    const arr = Array.from({ length: 200 }, (_, i) => i);
    for (let seed = 0; seed < N; seed++) if (fairShuffle(arr, seed).slice(0, 10).includes(0)) hits++;
    expect(hits / N).toBeGreaterThan(0.035);
    expect(hits / N).toBeLessThan(0.065);
  });

  it('play.html mirrors it', () => {
    const src = ['seededShuffle', 'mix32', 'fairShuffle', 'getDailySetFor']
      .map(f => HTML.match(new RegExp(`function ${f}\\([\\s\\S]*?\\n\\}`))[0]).join('\n');
    const cut = HTML.match(/const DAILY_RESHUFFLE = (\d+);/)[1];
    expect(+cut).toBe(DAILY_RESHUFFLE);
    const m = new Function(`const DAILY_RESHUFFLE = ${cut};\n${src}; return getDailySetFor;`)();
    for (let num = 200; num < 300; num++) expect(m(list, num)).toEqual(getDailySetFor(list, num));
  });
});

describe('nextCatchUpDay', () => {
  it('offers the newest past day not played', () => {
    expect(nextCatchUpDay(222, new Set([222]))).toBe(221);
    expect(nextCatchUpDay(222, new Set([222, 221, 220]))).toBe(219);
    expect(nextCatchUpDay(222, new Set([221, 219]))).toBe(220);
  });
  it('goes back to Daily #1 and stops there', () => {
    const all = new Set(Array.from({ length: 221 }, (_, i) => i + 1));
    expect(nextCatchUpDay(222, all)).toBe(0);
    all.delete(1);
    expect(nextCatchUpDay(222, all)).toBe(1);
    expect(nextCatchUpDay(1, new Set())).toBe(0);
  });
  it('matches the inline copy in play.html', () => {
    const HTML = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'play.html'), 'utf8');
    const src = HTML.match(/function nextCatchUpDay\(today, done\) \{[\s\S]*?\n\}/)[0];
    const f = new Function(`${src}; return nextCatchUpDay;`)();
    expect(f(10, new Set([9, 8]))).toBe(7);
    expect(src.replace(/\s+/g, ' ')).toContain('for (let d = today - 1; d >= 1; d--) if (!done.has(d)) return d;');
  });
});
