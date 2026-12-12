import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { norm } from './core.js';
import { pointInFeature, distanceToFeature } from './pin.js';
import { patchShapes } from './geo.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO = join(__dirname, '..');

// Extract RAW from play.html instead of duplicating it. RAW is the source
// of truth for the runtime; pulling it out by regex keeps the test honest
// without forcing another inline-mirror file.
const HTML = readFileSync(join(REPO, 'play.html'), 'utf8');
const m = HTML.match(/const RAW = (\[[\s\S]*?\n\]);/);
if (!m) throw new Error('Could not extract RAW array from play.html');
// eslint-disable-next-line no-eval
const RAW = eval(m[1]);

// Patched the way loadGeoJSON patches it, so these tests see the map the
// player sees.
const GEOJSON = JSON.parse(readFileSync(
  join(REPO, 'test-fixtures', 'ne_50m_admin_0_countries.geojson'),
  'utf8',
));
patchShapes(GEOJSON.features);

const featureByKey = {};
for (const feat of GEOJSON.features) {
  const p = feat.properties;
  for (const field of ['ADMIN', 'NAME', 'NAME_LONG', 'FORMAL_EN', 'NAME_ALT']) {
    if (p[field] && p[field] !== '-99') featureByKey[norm(p[field])] = feat;
  }
}

function resolve(canonical, aliases) {
  const names = [norm(canonical), ...aliases.map(norm)];
  for (const n of names) if (featureByKey[n]) return featureByKey[n];
  return null;
}

describe('country → GeoJSON coverage', () => {
  it('RAW was extracted from play.html', () => {
    // 195 UN states (incl. Holy See/Vatican) + Taiwan, Kosovo, Western
    // Sahara, Somaliland and Northern Cyprus — every place Natural Earth
    // draws as its own feature with itself as SOVEREIGNT. See
    // docs/country-list.md. Exact assertion guards against an accidental
    // row deletion or a regex slip.
    expect(RAW.length).toBe(200);
  });

  it('every RAW country resolves to a GeoJSON feature', () => {
    const unresolved = [];
    for (const [canonical, aliases] of RAW) {
      if (!resolve(canonical, aliases)) unresolved.push(canonical);
    }
    expect(unresolved).toEqual([]);
  });

  it('every resolved feature has a usable ADMIN id', () => {
    // promoteId: 'ADMIN' in the MapLibre source spec means ADMIN becomes the
    // feature id. If a feature's ADMIN is missing or '-99', setFeatureState
    // silently fails and the country will never paint.
    const bad = [];
    for (const [canonical, aliases] of RAW) {
      const feat = resolve(canonical, aliases);
      if (!feat) continue;
      const admin = feat.properties && feat.properties.ADMIN;
      if (!admin || admin === '-99') bad.push({ canonical, admin });
    }
    expect(bad).toEqual([]);
  });

  it('no two RAW countries resolve to the same feature', () => {
    const seen = new Map();
    const dups = [];
    for (const [canonical, aliases] of RAW) {
      const feat = resolve(canonical, aliases);
      if (!feat) continue;
      const admin = feat.properties.ADMIN;
      if (seen.has(admin)) dups.push({ admin, first: seen.get(admin), second: canonical });
      else seen.set(admin, canonical);
    }
    expect(dups).toEqual([]);
  });
});

// The Pin Drop reveal paints the answer's shape green and drops a star on
// its capital. If the capital sits outside the lit shape, the reveal reads
// as "only part of the country lit up" (the Cyprus report: Nicosia's center
// is inside Natural Earth's Northern Cyprus at 1:50m). Coastal capitals can
// sit a few km off the generalized coastline, so allow that, but a capital
// must never fall inside another country's shape.
describe('capitals sit on their own country', () => {
  const cm = HTML.match(/const CAPITALS = (\{[\s\S]*?\n\});/);
  if (!cm) throw new Error('Could not extract CAPITALS from play.html');
  // eslint-disable-next-line no-eval
  const CAPITALS = eval('(' + cm[1] + ')');
  const COAST_KM = 5;
  // Known, open. Natural Earth 5.1.2 draws Morocco over the western two-thirds
  // of Western Sahara and leaves Western Sahara only the strip east of the
  // berm, so El Aaiún is 170 km off its shape and inside Morocco's. Drop it
  // once that shape is settled.
  const KNOWN = new Set(['Western Sahara']);

  it('every capital is inside, or within a few km of, its own shape', () => {
    const off = [];
    for (const [canonical, aliases] of RAW) {
      if (KNOWN.has(canonical)) continue;
      const feat = resolve(canonical, aliases);
      const cap = CAPITALS[canonical];
      if (!feat || !cap) { off.push({ canonical, missing: !feat ? 'feature' : 'capital' }); continue; }
      const { km } = distanceToFeature(feat, cap.lng, cap.lat);
      if (km > COAST_KM) off.push({ canonical, km: Math.round(km * 10) / 10 });
    }
    expect(off).toEqual([]);
  });

  it('no capital falls inside a different country', () => {
    const wrong = [];
    for (const [canonical, aliases] of RAW) {
      if (KNOWN.has(canonical)) continue;
      const feat = resolve(canonical, aliases);
      const cap = CAPITALS[canonical];
      if (!feat || !cap) continue;
      for (const other of GEOJSON.features) {
        if (other !== feat && pointInFeature(other, cap.lng, cap.lat)) {
          wrong.push({ canonical, inside: other.properties.ADMIN });
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});
