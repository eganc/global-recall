import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  encodeFootsteps, decodeFootsteps, cleanName, dailySeedFor, dailyDateFor, bestPinIndex, kmCaption,
} from './footsteps.js';
import { getDailyNumber, getDailySeed, DAILY_LAUNCH } from './core.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const HTML = readFileSync(join(__dirname, '..', 'play.html'), 'utf8');

const PINS = [
  { lng: -75.02, lat: -9.19 }, { lng: -6.85, lat: 33.97 }, { lng: 37.9, lat: 0.02 },
  { lng: 53.69, lat: 32.43 }, { lng: 179.99, lat: -89.99 }, { lng: -180, lat: 90 },
  { lng: 0, lat: 0 }, { lng: 19.15, lat: 51.92 }, { lng: 103.85, lat: 46.86 }, { lng: -71.54, lat: -35.68 },
];

describe('footsteps payload', () => {
  it('round-trips day, name and ten pins to about a kilometre', () => {
    const raw = encodeFootsteps({ day: 207, name: 'Egan', pins: PINS });
    const back = decodeFootsteps(raw);
    expect(back.day).toBe(207);
    expect(back.name).toBe('Egan');
    expect(back.pins).toHaveLength(10);
    back.pins.forEach((p, i) => {
      expect(Math.abs(p.lng - PINS[i].lng)).toBeLessThan(0.006);
      expect(Math.abs(p.lat - PINS[i].lat)).toBeLessThan(0.006);
    });
  });

  it('is URL-safe and short enough for a text message', () => {
    const raw = encodeFootsteps({ day: 207, name: 'Grandma Jo 👵', pins: PINS });
    expect(raw).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(raw.length).toBeLessThan(90);
    expect(decodeFootsteps(raw).name).toBe('Grandma Jo 👵');
  });

  it('does not spell out the places in the link', () => {
    const raw = encodeFootsteps({ day: 207, name: '', pins: PINS });
    for (const p of PINS.slice(0, 4)) expect(raw).not.toContain(String(p.lng));
  });

  it('allows an empty name', () => {
    expect(decodeFootsteps(encodeFootsteps({ day: 3, name: '', pins: PINS.slice(0, 2) })))
      .toEqual({ day: 3, name: '', pins: [{ lng: -75.02, lat: -9.19 }, { lng: -6.85, lat: 33.97 }] });
  });

  it('rejects junk instead of throwing', () => {
    for (const bad of [null, '', 'x', '2.207..AAAA', '1.abc..AAAA', '1.0..AAAAAAAA', '1.207.!!.AAAAAAAA',
      '1.207..AAA', '1.207..', `1.207..${'A'.repeat(60)}`]) {
      expect(decodeFootsteps(bad)).toBeNull();
    }
  });

  it('rejects coordinates off the planet', () => {
    // lng = 200.00 → 20000 = 0x4E20
    const buf = new Uint8Array([0x20, 0x4e, 0, 0]);
    const b64 = btoa(String.fromCharCode(...buf)).replace(/=+$/, '');
    expect(decodeFootsteps(`1.5..${b64}`)).toBeNull();
  });

  it('caps and cleans the name', () => {
    expect(cleanName('  A very long board name indeed ')).toBe('A very long bo');
    expect(cleanName('Mum\n\t')).toBe('Mum');
    expect(cleanName(null)).toBe('');
  });
});

describe('dailySeedFor', () => {
  it('matches the seed the game used on that day', () => {
    for (const ms of [DAILY_LAUNCH, DAILY_LAUNCH + 1000, Date.UTC(2026, 11, 4, 23, 59), Date.UTC(2027, 1, 28, 12)]) {
      const num = getDailyNumber(ms);
      expect(dailySeedFor(num)).toBe(getDailySeed(new Date(ms)));
      expect(getDailyNumber(dailyDateFor(num).getTime())).toBe(num);
    }
  });
});

describe('bestPinIndex', () => {
  it('prefers score, then distance, then the earliest round', () => {
    expect(bestPinIndex([{ score: 400, km: 90 }, { score: 500, km: 0 }, { score: 500, km: 0 }])).toBe(1);
    expect(bestPinIndex([{ score: 500, km: 12 }, { score: 500, km: 3 }])).toBe(1);
    expect(bestPinIndex([{ score: 90, km: 0, d: 80 }, { score: 90, km: 0, d: 40 }])).toBe(1);
    expect(bestPinIndex([])).toBe(-1);
  });
});

describe('kmCaption', () => {
  it('reads bullseye for a hit and whole km otherwise', () => {
    expect(kmCaption(0)).toBe('bullseye');
    expect(kmCaption(0.4)).toBe('1 km');
    expect(kmCaption(1899.6)).toBe('1,900 km');
  });
});

describe('snapshot emoji', () => {
  it('gives every country in RAW its own illustration', () => {
    const raw = eval(HTML.match(/const RAW = (\[[\s\S]*?\n\]);/)[1]);
    const emoji = eval(`(${HTML.match(/const SNAP_EMOJI = (\{[\s\S]*?\n\});/)[1]})`);
    const missing = raw.map(r => r[0]).filter(n => !emoji[n]);
    expect(missing).toEqual([]);
    expect(Object.keys(emoji).filter(k => !raw.some(r => r[0] === k))).toEqual([]);
  });
});
