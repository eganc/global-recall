import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { featureCentroid, featureAltitude, altitudeToZoom, featureSpan, spanToZoom, patchShapes } from './geo.js';
import { pointInFeature } from './pin.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const GEOJSON = JSON.parse(readFileSync(
  join(__dirname, '..', 'test-fixtures', 'ne_50m_admin_0_countries.geojson'),
  'utf8',
));

function findByAdmin(name) {
  return GEOJSON.features.find(f => f.properties && f.properties.ADMIN === name);
}

describe('featureCentroid', () => {
  it('returns a sensible lat/lng for a Polygon feature', () => {
    const france = findByAdmin('France');
    const c = featureCentroid(france);
    expect(c).not.toBeNull();
    // France: roughly between 42N–51N and -5W–9E. Centroid is anywhere in there.
    expect(c.lat).toBeGreaterThan(35);
    expect(c.lat).toBeLessThan(55);
    expect(c.lng).toBeGreaterThan(-10);
    expect(c.lng).toBeLessThan(15);
  });

  it('returns null for a feature without geometry', () => {
    expect(featureCentroid({})).toBeNull();
    expect(featureCentroid({ geometry: null })).toBeNull();
    expect(featureCentroid({ geometry: { type: 'Polygon', coordinates: [[]] } })).toBeNull();
  });

  it('keeps Fiji in the Pacific, though it sits on both sides of the dateline', () => {
    const c = featureCentroid(findByAdmin('Fiji'));
    expect(c.lng).toBeGreaterThan(177);
    expect(c.lng).toBeLessThan(180);
    expect(c.lat).toBeCloseTo(-17.6, 0);
  });

  it('picks the largest ring for a MultiPolygon', () => {
    const indonesia = findByAdmin('Indonesia');
    const c = featureCentroid(indonesia);
    expect(c).not.toBeNull();
    // Indonesia spans a wide range; the largest ring is one of the bigger islands.
    // Just sanity-check that the centroid is in the Indonesian archipelago bbox.
    expect(c.lat).toBeGreaterThan(-12);
    expect(c.lat).toBeLessThan(10);
    expect(c.lng).toBeGreaterThan(90);
    expect(c.lng).toBeLessThan(145);
  });
});

describe('featureAltitude', () => {
  it('returns a small altitude for a small country', () => {
    const andorra = findByAdmin('Andorra');
    const alt = featureAltitude(andorra);
    expect(alt).toBeLessThan(0.5);
  });

  it('returns a large altitude for a big country', () => {
    const russia = findByAdmin('Russia');
    const alt = featureAltitude(russia);
    expect(alt).toBeGreaterThan(1.5);
  });

  it('handles New Zealand antimeridian crossing without ballooning the span', () => {
    // Regression test for the "NZ zooms bizarrely out" bug — NZ geometry
    // includes the Chatham Islands and subantarctic dependencies, which
    // in some Natural Earth releases cross the 180° antimeridian. A
    // naïve max-min calculation read this as a 352° span and capped
    // altitude to 2.5 (the same as Russia), zooming far too wide.
    const nz = findByAdmin('New Zealand');
    expect(nz).toBeDefined();
    const alt = featureAltitude(nz);
    // NZ is closer to Andorra-sized than to Russia-sized at the country
    // scale. Should land below the global average altitude.
    expect(alt).toBeLessThan(1.5);
  });

  it('handles Fiji antimeridian crossing', () => {
    const fiji = findByAdmin('Fiji');
    if (!fiji) return;
    const alt = featureAltitude(fiji);
    expect(alt).toBeLessThan(1.0);
  });

  it('falls back to 1.5 for malformed geometry', () => {
    expect(featureAltitude({})).toBe(1.5);
    expect(featureAltitude({ geometry: null })).toBe(1.5);
    expect(featureAltitude({ geometry: { type: 'Polygon', coordinates: [[]] } })).toBe(1.5);
  });
});

describe('featureSpan + spanToZoom (cluster-aware zoom)', () => {
  it('keeps an archipelago together instead of zooming to one island', () => {
    // The Bahamas' largest island is ~1° — largest-only zoomed in to ~7.8 and
    // showed open ocean. The cluster spans the islands (~6°) → a sane zoom.
    const bahamas = findByAdmin('The Bahamas');
    expect(bahamas).toBeDefined();
    expect(featureSpan(bahamas)).toBeGreaterThan(3);
    expect(spanToZoom(featureSpan(bahamas))).toBeLessThanOrEqual(4.5);
  });

  it('excludes far-flung territories for continental nations', () => {
    // US cluster = contiguous mainland (~58°); Alaska/Hawaii are >30° away and
    // must not balloon the span into a hemisphere zoom.
    const us = findByAdmin('United States of America');
    const span = featureSpan(us);
    expect(span).toBeGreaterThan(40);
    expect(span).toBeLessThan(75);
    expect(spanToZoom(span)).toBeLessThanOrEqual(2.0);
  });

  it('zooms a small single country in close', () => {
    expect(spanToZoom(featureSpan(findByAdmin('Andorra')))).toBeGreaterThanOrEqual(6);
  });

  it('falls back to a default span for malformed geometry', () => {
    expect(featureSpan({})).toBe(8);
    expect(featureSpan({ geometry: { type: 'Polygon', coordinates: [[]] } })).toBe(8);
  });

  it('spanToZoom is monotonically non-increasing', () => {
    const samples = [0.2, 0.5, 1, 2, 4, 8, 15, 27, 44, 100];
    let prev = Infinity;
    for (const s of samples) { const z = spanToZoom(s); expect(z).toBeLessThanOrEqual(prev); prev = z; }
  });
});

describe('altitudeToZoom', () => {
  it('maps a tiny altitude to a high zoom level', () => {
    expect(altitudeToZoom(0.25)).toBeGreaterThan(4.5);
    expect(altitudeToZoom(0.25)).toBeLessThanOrEqual(5.0);
  });

  it('maps a large altitude to a low zoom level', () => {
    expect(altitudeToZoom(2.5)).toBeGreaterThanOrEqual(1.0);
    expect(altitudeToZoom(2.5)).toBeLessThan(2.0);
  });

  it('is monotonically decreasing', () => {
    const samples = [0.25, 0.5, 1.0, 1.5, 2.0, 2.5];
    let prev = Infinity;
    for (const a of samples) {
      const z = altitudeToZoom(a);
      expect(z).toBeLessThanOrEqual(prev);
      prev = z;
    }
  });

  it('clamps inside [1.0, 5.0]', () => {
    expect(altitudeToZoom(0)).toBeLessThanOrEqual(5.0);
    expect(altitudeToZoom(10)).toBeGreaterThanOrEqual(1.0);
  });
});

describe('patchShapes', () => {
  const fixture = () => JSON.parse(readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', 'test-fixtures', 'ne_50m_admin_0_countries.geojson'), 'utf8'));
  const stPeters = [12.4534, 41.9029];

  it('moves Vatican onto St Peter\'s and moves Italy\'s hole with it', () => {
    const feats = patchShapes(fixture().features);
    const vat = feats.find(f => f.properties.ADMIN === 'Vatican');
    const ita = feats.find(f => f.properties.ADMIN === 'Italy');
    expect(pointInFeature(vat, ...stPeters)).toBe(true);
    expect(pointInFeature(ita, ...stPeters)).toBe(false);
    // The old spot on the Janiculum is Italy again, not a gap.
    expect(pointInFeature(ita, 12.4335, 41.9015)).toBe(true);
    expect(pointInFeature(vat, 12.4335, 41.9015)).toBe(false);
  });

  it('keeps each ring\'s winding, so the hole stays a hole', () => {
    const before = fixture().features;
    const oldVat = before.find(f => f.properties.ADMIN === 'Vatican').geometry.coordinates[0];
    const area = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a; };
    const feats = patchShapes(before.map(f => JSON.parse(JSON.stringify(f))));
    const newVat = feats.find(f => f.properties.ADMIN === 'Vatican').geometry.coordinates[0];
    expect(Math.sign(area(newVat))).toBe(Math.sign(area(oldVat)));
  });

  it('is a no-op on a second run and on unexpected data', () => {
    const feats = patchShapes(fixture().features);
    const once = JSON.stringify(feats);
    expect(JSON.stringify(patchShapes(feats))).toBe(once);
    expect(patchShapes([{ properties: { ADMIN: 'Vatican' }, geometry: null }])).toHaveLength(1);
    expect(patchShapes(undefined)).toBeUndefined();
  });
});

describe('patchShapes: Western Sahara', () => {
  const load = () => patchShapes(JSON.parse(readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', 'test-fixtures', 'ne_50m_admin_0_countries.geojson'), 'utf8')).features);
  const feats = load();
  const ws = feats.find(f => f.properties.ADMIN === 'Western Sahara');
  const ma = feats.find(f => f.properties.ADMIN === 'Morocco');

  it('gives Western Sahara the whole territory, coast included', () => {
    for (const [lng, lat] of [[-13.2033, 27.1536], [-11.67, 26.74], [-10.57, 26.16], [-15.0, 23.0]]) {
      expect(pointInFeature(ws, lng, lat)).toBe(true);
      expect(pointInFeature(ma, lng, lat)).toBe(false);
    }
  });

  it('leaves Morocco north of the 27°40\' line', () => {
    for (const [lng, lat] of [[-6.85, 34.02], [-9.6, 30.42], [-11.1, 28.44]]) {
      expect(pointInFeature(ma, lng, lat)).toBe(true);
      expect(pointInFeature(ws, lng, lat)).toBe(false);
    }
    const minLat = Math.min(...ma.geometry.coordinates[0].map(c => c[1]));
    expect(minLat).toBeGreaterThan(27.5);
  });

  it('produces one closed ring each and is a no-op on a second run', () => {
    for (const f of [ws, ma]) {
      const r = f.geometry.coordinates[0];
      expect(f.geometry.coordinates).toHaveLength(1);
      expect(r[0]).toEqual(r[r.length - 1]);
    }
    const once = JSON.stringify([ws, ma]);
    patchShapes(feats);
    expect(JSON.stringify([ws, ma])).toBe(once);
  });
});
