import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import * as K from './curio.js';
import { getDailySetFor } from './core.js';
import { COUNTRY_NAMES } from './countries.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const HTML = readFileSync(join(__dirname, '..', 'play.html'), 'utf8');
const countries = COUNTRY_NAMES.map(canonical => ({ canonical, aliases: [] }));

describe('play.html mirror', () => {
  it('is a verbatim copy of src/curio.js without the exports', () => {
    const src = readFileSync(join(__dirname, 'curio.js'), 'utf8');
    const body = src.slice(src.indexOf('export const CURIO_KM_PER_PT')).replace(/^export /gm, '').trim();
    const m = HTML.match(/\/\/ ── Mirror of src\/curio\.js[^\n]*\n([\s\S]*?)\n\/\/ ── end curio mirror/);
    expect(m).toBeTruthy();
    expect(m[1].trim()).toBe(body);
  });
});

describe('CURIOS', () => {
  for (const [day, c] of Object.entries(K.CURIOS)) {
    it(`#${day} ${c.name.en} sits in one of that Daily's ten`, () => {
      const ten = getDailySetFor(countries, Number(day), 10).map(x => x.canonical);
      expect(ten).toContain(c.country);
    });
    it(`#${day} has both languages and a sane place`, () => {
      for (const l of ['en', 'fr']) {
        expect(c.name[l]).toBeTruthy();
        expect(c.text[l].length).toBeGreaterThan(40);
        expect(c.text[l].length).toBeLessThan(260);
      }
      expect(Math.abs(c.lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(c.lng)).toBeLessThanOrEqual(180);
      expect(c.wiki).toMatch(/^\S+$/);
    });
  }
});

describe('curioFor', () => {
  it('finds a day by number or string, with the day on it', () => {
    expect(K.curioFor(229).name.en).toBe('Diomede Islands');
    expect(K.curioFor('229').day).toBe(229);
  });
  it('is null for a day without one', () => {
    expect(K.curioFor(1)).toBe(null);
    expect(K.curioFor('toString')).toBe(null);
  });
});

describe('curioScore', () => {
  it('loses a point per 20 km from 100', () => {
    expect(K.curioScore(0)).toBe(100);
    expect(K.curioScore(9)).toBe(100);
    expect(K.curioScore(769)).toBe(62);
    expect(K.curioScore(2000)).toBe(0);
    expect(K.curioScore(9000)).toBe(0);
  });
  it('treats junk as zero', () => {
    expect(K.curioScore(NaN)).toBe(0);
    expect(K.curioScore(-5)).toBe(0);
  });
});

describe('curioWikiUrl', () => {
  it('links the English article and searches French Wikipedia', () => {
    expect(K.curioWikiUrl(K.curioFor(236), 'en')).toBe('https://en.wikipedia.org/wiki/Alert,_Nunavut');
    expect(K.curioWikiUrl(K.curioFor(239), 'fr')).toBe('https://fr.wikipedia.org/w/index.php?search=Baerle-Duc&go=Go');
    expect(K.curioWikiUrl(K.curioFor(227), 'fr')).toContain('search=Lumbini');
  });
});
