// Builds water.json: the rivers and lakes drawn on the map once you zoom in,
// so a capital can be found by its river (Cairo on the Nile, Rome on the
// Tiber). Natural Earth 5.1.2, public domain:
//   rivers: ne_10m_rivers_lake_centerlines, scalerank 0-7. Rank 7 is where
//           the capital rivers that 1:50m drops come in (Tevere, Chao Phraya,
//           Sava); rank 8+ is mostly tributaries nobody would navigate by.
//   lakes:  ne_50m_lakes, everything. The country shapes are solid over
//           inland water, so these go back on top in the ocean colour.
// Each feature keeps only `r`, its scalerank, which the map uses to fade the
// smaller rivers in later. Coordinates are simplified and rounded to keep the
// file light enough for phones.
//
//   node scripts/build-water.mjs [dir-with-geojson]
//
// Without a directory it downloads the two files from GitHub.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/';
const MAX_RIVER_RANK = 7;
// Douglas-Peucker tolerance in degrees. Rivers stay tight (about 1 km) because
// Cairo and friends sit a kilometre or two off the bank, and a looser line
// could put the river on the wrong side of the capital. Lakes can be rougher.
const RIVER_TOL = 0.01;
const LAKE_TOL = 0.015;
const DIGITS = 3;     // about 100 m

async function load(name) {
  const dir = process.argv[2];
  if (dir) return JSON.parse(readFileSync(join(dir, `${name}.geojson`), 'utf8'));
  const res = await fetch(`${NE}${name}.geojson`);
  if (!res.ok) throw new Error(`${res.status} fetching ${name}`);
  return res.json();
}

function dp(pts, tol) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let max = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      // A closed ring starts and ends on the same point: measure from it.
      const d = len < 1e-9 ? Math.hypot(pts[i][0] - ax, pts[i][1] - ay)
        : Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
      if (d > max) { max = d; idx = i; }
    }
    if (max > tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const f = 10 ** DIGITS;
const round = (pts) => pts.map(([x, y]) => [Math.round(x * f) / f, Math.round(y * f) / f]);
const line = (pts) => round(dp(pts, RIVER_TOL));
const ring = (pts) => {
  const r = round(dp(pts, LAKE_TOL));
  return r.length >= 4 ? r : null;
};

const rivers = (await load('ne_10m_rivers_lake_centerlines')).features
  .filter(x => x.properties.scalerank <= MAX_RIVER_RANK && x.geometry)
  .map(x => {
    const g = x.geometry;
    const parts = (g.type === 'LineString' ? [g.coordinates] : g.coordinates).map(line).filter(p => p.length >= 2);
    return { type: 'Feature', properties: { r: x.properties.scalerank }, geometry: { type: 'MultiLineString', coordinates: parts } };
  })
  .filter(x => x.geometry.coordinates.length);

const lakes = (await load('ne_50m_lakes')).features
  .filter(x => x.geometry)
  .map(x => {
    const g = x.geometry;
    const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
      .map(p => { const outer = ring(p[0]); return outer ? [outer, ...p.slice(1).map(ring).filter(Boolean)] : null; })
      .filter(Boolean);
    return { type: 'Feature', properties: { r: x.properties.scalerank }, geometry: { type: 'MultiPolygon', coordinates: polys } };
  })
  .filter(x => x.geometry.coordinates.length);

const out = {
  source: 'Natural Earth 5.1.2 (public domain): ne_10m_rivers_lake_centerlines scalerank <= 7, ne_50m_lakes',
  rivers: { type: 'FeatureCollection', features: rivers },
  lakes: { type: 'FeatureCollection', features: lakes },
};
const json = JSON.stringify(out);
writeFileSync(join(ROOT, 'water.json'), json);
console.error(`water.json: ${rivers.length} rivers, ${lakes.length} lakes, ${(json.length / 1024).toFixed(0)} KB`);
