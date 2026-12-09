import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseClassParam, classLink, classSeed, packDeal, packPool, PACK_KIND, PACK_SETS } from './packs.js';
import { pointInFeature, distanceToFeature, PIN_GRACE_KM } from './pin.js';
import { cleanKind } from './boards.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CANADA = JSON.parse(readFileSync(join(__dirname, '..', 'canada.json'), 'utf8'));
const feat = (g) => ({ type: 'Feature', properties: {}, geometry: g });

describe('canada.json', () => {
  it('has the 13 provinces and territories', () => {
    expect(CANADA.prov.map(p => p.id).sort()).toEqual(
      ['ab', 'bc', 'mb', 'nb', 'nl', 'ns', 'nt', 'nu', 'on', 'pe', 'qc', 'sk', 'yt']);
  });
  it('puts every capital in (or within the grace of) its own province', () => {
    for (const p of CANADA.prov) {
      expect(distanceToFeature(feat(p.geom), p.cap.lng, p.cap.lat).km, p.id).toBeLessThanOrEqual(PIN_GRACE_KM);
    }
  });
  it('puts Winnipeg in Manitoba and not in Saskatchewan', () => {
    const by = id => feat(CANADA.prov.find(p => p.id === id).geom);
    expect(pointInFeature(by('mb'), -97.14, 49.9)).toBe(true);
    expect(pointInFeature(by('sk'), -97.14, 49.9)).toBe(false);
  });
  it('puts every city on Canadian land', () => {
    for (const c of CANADA.city) {
      const near = CANADA.prov.some(p => distanceToFeature(feat(p.geom), c.lng, c.lat).km <= PIN_GRACE_KM);
      expect(near, c.id).toBe(true);
    }
  });
  it('gives every place a French name and a unique id', () => {
    const all = [...CANADA.prov, ...CANADA.city, ...CANADA.water];
    for (const x of all) expect(x.fr, x.id).toBeTruthy();
    expect(new Set(all.map(x => x.id)).size).toBe(all.length);
  });
});

describe('class codes', () => {
  it('reads a code and set from a bare param or a whole link', () => {
    expect(parseClassParam('K7QWXM.prov')).toEqual({ id: 'K7QWXM', set: 'prov' });
    expect(parseClassParam('https://globalrecall.app/play?class=k7qwxm.water&ref=class')).toEqual({ id: 'K7QWXM', set: 'water' });
    expect(parseClassParam('K7QWXM')).toEqual({ id: 'K7QWXM', set: 'mix' });
  });
  it('rejects bad codes and unknown sets', () => {
    expect(parseClassParam('K7QWX.prov')).toBe(null);
    expect(parseClassParam('K7QWX0.prov')).toBe(null);   // 0 isn't in the alphabet
    expect(parseClassParam('K7QWXM.flags')).toBe(null);
  });
  it('round-trips a link', () => {
    expect(parseClassParam(classLink('https://globalrecall.app/play', 'K7QWXM', 'city'))).toEqual({ id: 'K7QWXM', set: 'city' });
  });
  it('uses board kinds the server accepts', () => {
    for (const s of PACK_SETS) expect(cleanKind(PACK_KIND[s])).toBe(PACK_KIND[s]);
  });
});

describe('packDeal', () => {
  it('gives a class the same ten all day and new ones the next', () => {
    const a = packDeal(CANADA, 'mix', classSeed('K7QWXM', 'mix', 220)).map(x => x.id);
    const b = packDeal(CANADA, 'mix', classSeed('K7QWXM', 'mix', 220)).map(x => x.id);
    const c = packDeal(CANADA, 'mix', classSeed('K7QWXM', 'mix', 221)).map(x => x.id);
    expect(a).toEqual(b);
    expect(a).toHaveLength(10);
    expect(new Set(a).size).toBe(10);
    expect(c).not.toEqual(a);
  });
  it('draws only from the chosen set', () => {
    const ids = new Set(packPool(CANADA, 'water').map(x => x.id));
    for (const x of packDeal(CANADA, 'water', 1)) expect(ids.has(x.id)).toBe(true);
  });
});
