// Builds water/: the rivers, lakes, coastlines and land borders drawn over the
// country shapes as you zoom in, so a capital can be found by its river (Cairo
// on the Nile, Rome on the Tiber) or its harbour. Natural Earth 5.1.2, public
// domain. Two stages, so a Chromebook never holds more than it's looking at:
//
//   water/world.json  Loaded the first time you zoom in at all. Major rivers
//                     (1:10m centerlines, scalerank <= 5) and the bigger 1:50m
//                     lakes, simplified to a few km.
//   water/X_Y.json    One per 10-degree square that has anything in it
//                     (X = floor((lng+180)/10), Y = floor((lat+90)/10)).
//                     Loaded only for the squares on screen, from country-level
//                     zoom. Every 1:10m river and lake, the 1:10m land and the
//                     sea around it (to redraw the coast at full detail) and
//                     the 1:10m land borders, clipped to the square.
//   water/index.json  Which squares exist, so the map never asks for an empty one.
//   water/fine/X_Y.json  5-degree squares, loaded only at city-level zoom: the
//                     regional river sets Natural Earth has for North America
//                     and Europe (the Rideau, the Spree), which go well past
//                     what the global set carries. fine/index.json lists them.
//
// Each feature carries only what the map styles by: `r` (scalerank) on
// rivers and lakes.
//
//   node scripts/build-water.mjs [dir-with-geojson]
//
// Without a directory it downloads the files from GitHub. polygon-clipping is
// a devDependency used here only; nothing new ships to players.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pc from 'polygon-clipping';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'water');
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/';
const CELL = 10;

// World stage: rough. Rivers stay a little tighter than lakes and borders
// because they're what you line a capital up against.
const WORLD = { riverRank: 5, riverTol: 0.06, lakeTol: 0.05, digits: 2 };
// Square stage: about 300 m, rounded to about 100 m.
const DETAIL = { tol: 0.003, digits: 3 };

async function load(name) {
  const dir = process.argv[2];
  if (dir) return JSON.parse(readFileSync(join(dir, `${name}.geojson`), 'utf8'));
  const res = await fetch(`${NE}${name}.geojson`);
  if (!res.ok) throw new Error(`${res.status} fetching ${name}`);
  return res.json();
}

// ── geometry helpers ───────────────────────────────────────────────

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

const rounder = (digits) => { const f = 10 ** digits; return (pts) => pts.map(([x, y]) => [Math.round(x * f) / f, Math.round(y * f) / f]); };
const dedupe = (pts) => pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
const line = (pts, tol, digits) => dedupe(rounder(digits)(dp(pts, tol)));
const ring = (pts, tol, digits) => { const r = dedupe(rounder(digits)(dp(pts, tol))); return r.length >= 4 ? r : null; };
const poly = (p, tol, digits) => { const o = ring(p[0], tol, digits); return o && [o, ...p.slice(1).map(h => ring(h, tol, digits)).filter(Boolean)]; };

// Shoelace area in square degrees: good enough to rank lakes by size.
function ringArea(r) {
  let a = 0;
  for (let i = 1; i < r.length; i++) a += r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1];
  return Math.abs(a) / 2;
}
const lines = (g) => g.type === 'LineString' ? [g.coordinates] : g.coordinates;
const polys = (g) => g.type === 'Polygon' ? [g.coordinates] : g.coordinates;

function bboxOf(coords) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of coords) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}

// Liang-Barsky: clip a polyline to a box, splitting it where it leaves.
function clipLine(pts, [x0, y0, x1, y1]) {
  const out = [];
  let cur = null;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const dx = bx - ax, dy = by - ay;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const t = q / p;
      if (p < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; }
      else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
    }
    if (!ok) { if (cur) { out.push(cur); cur = null; } continue; }
    const s = [ax + t0 * dx, ay + t0 * dy], e = [ax + t1 * dx, ay + t1 * dy];
    if (!cur) cur = [s];
    cur.push(e);
    if (t1 < 1) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out.filter(l => l.length >= 2);
}

// ── sources ────────────────────────────────────────────────────────

const [rivers10, lakes10, lakes50, land10, borders10] = await Promise.all([
  'ne_10m_rivers_lake_centerlines', 'ne_10m_lakes', 'ne_50m_lakes', 'ne_10m_land',
  'ne_10m_admin_0_boundary_lines_land',
].map(load));

const fc = (features) => ({ type: 'FeatureCollection', features });
const feat = (properties, geometry) => ({ type: 'Feature', properties, geometry });
const mls = (g, tol, digits) => ({ type: 'MultiLineString', coordinates: lines(g).map(l => line(l, tol, digits)).filter(l => l.length >= 2) });

// ── world stage ────────────────────────────────────────────────────

const W = WORLD;
const world = {
  rivers: fc(rivers10.features
    .filter(f => f.geometry && f.properties.scalerank <= W.riverRank)
    .map(f => feat({ r: f.properties.scalerank }, mls(f.geometry, W.riverTol, W.digits)))
    .filter(f => f.geometry.coordinates.length)),
  // Lakes under about 0.1 square degrees (30 km across) wait for the squares.
  lakes: fc(lakes50.features
    .filter(f => f.geometry && polys(f.geometry).some(p => ringArea(p[0]) > 0.1))
    .map(f => feat({ r: f.properties.scalerank }, { type: 'MultiPolygon', coordinates: polys(f.geometry).map(p => poly(p, W.lakeTol, W.digits)).filter(Boolean) }))
    .filter(f => f.geometry.coordinates.length)),
};

// ── fine stage ─────────────────────────────────────────────────────

const FINE = { cell: 5, tol: 0.002, digits: 3 };
async function buildFine() {
  const regional = (await Promise.all(['ne_10m_rivers_north_america', 'ne_10m_rivers_europe'].map(load)))
    .flatMap(d => d.features).filter(f => f.geometry);
  const sq = new Map();
  const C = FINE.cell;
  const fbox = (X, Y) => [X * C - 180, Y * C - 90, (X + 1) * C - 180, (Y + 1) * C - 90];
  for (const f of regional) {
    for (const raw of lines(f.geometry)) {
      const l = line(raw, FINE.tol, FINE.digits);
      if (l.length < 2) continue;
      const bb = bboxOf(l);
      for (let X = Math.floor((bb[0] + 180) / C); X <= Math.floor((bb[2] + 180) / C); X++) {
        for (let Y = Math.floor((bb[1] + 90) / C); Y <= Math.floor((bb[3] + 90) / C); Y++) {
          const parts = clipLine(l, fbox(X, Y)).map(p => dedupe(rounder(FINE.digits)(p))).filter(p => p.length >= 2);
          if (!parts.length) continue;
          const k = `${X}_${Y}`;
          if (!sq.has(k)) sq.set(k, []);
          sq.get(k).push(feat({ r: f.properties.scalerank }, { type: 'MultiLineString', coordinates: parts }));
        }
      }
    }
  }
  const dir = join(OUT, 'fine');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const sizes = [];
  for (const [k, feats] of [...sq].sort()) {
    const json = JSON.stringify({ rivers: fc(feats) });
    writeFileSync(join(dir, `${k}.json`), json);
    sizes.push([k, json.length]);
  }
  writeFileSync(join(dir, 'index.json'), JSON.stringify(sizes.map(x => x[0])));
  sizes.sort((a, b) => b[1] - a[1]);
  const total = sizes.reduce((a, x) => a + x[1], 0);
  console.error(`water/fine: ${sizes.length} squares, ${(total / 1024).toFixed(0)} KB total; biggest ${sizes.slice(0, 3).map(([k, n]) => `${k} ${(n / 1024).toFixed(0)} KB`).join(', ')}; median ${(sizes[sizes.length >> 1][1] / 1024).toFixed(0)} KB`);
}
if (process.env.FINE_ONLY) { await buildFine(); process.exit(0); }

// ── square stage ───────────────────────────────────────────────────

if (process.env.WORLD_ONLY) {
  for (const k of Object.keys(world)) console.error(k, world[k].features.length, `${(JSON.stringify(world[k]).length / 1024).toFixed(0)} KB`);
  process.exit(0);
}

const cells = new Map();   // "X_Y" -> { rivers, lakes, borders, land, sea }
const cellOf = (key) => {
  if (!cells.has(key)) cells.set(key, { rivers: [], lakes: [], borders: [], land: [], sea: [] });
  return cells.get(key);
};
const box = (X, Y) => [X * CELL - 180, Y * CELL - 90, (X + 1) * CELL - 180, (Y + 1) * CELL - 90];
function cellsFor(bb) {
  const out = [];
  for (let X = Math.max(0, Math.floor((bb[0] + 180) / CELL)); X <= Math.min(360 / CELL - 1, Math.floor((bb[2] + 180) / CELL)); X++)
    for (let Y = Math.max(0, Math.floor((bb[1] + 90) / CELL)); Y <= Math.min(180 / CELL - 1, Math.floor((bb[3] + 90) / CELL)); Y++)
      out.push([X, Y]);
  return out;
}

const D = DETAIL;
const tidyLine = (l) => dedupe(rounder(D.digits)(l));
// Lines (rivers, borders): simplify, then clip into each square they cross.
function addLines(features, kind, props) {
  for (const f of features) {
    if (!f.geometry) continue;
    for (const raw of lines(f.geometry)) {
      const l = line(raw, D.tol, D.digits);
      if (l.length < 2) continue;
      for (const [X, Y] of cellsFor(bboxOf(l))) {
        const parts = clipLine(l, box(X, Y)).map(tidyLine).filter(p => p.length >= 2);
        if (parts.length) cellOf(`${X}_${Y}`)[kind].push(feat(props(f), { type: 'MultiLineString', coordinates: parts }));
      }
    }
  }
}
addLines(rivers10.features, 'rivers', f => ({ r: f.properties.scalerank }));
addLines(borders10.features, 'borders', () => ({}));

// Lakes: whole, into every square they touch. A lake drawn twice in the
// same colour looks the same, and clipping fills leaves seams.
for (const f of lakes10.features) {
  if (!f.geometry) continue;
  const coords = polys(f.geometry).map(p => poly(p, D.tol, D.digits)).filter(Boolean);
  if (!coords.length) continue;
  for (const [X, Y] of cellsFor(bboxOf(coords.flatMap(p => p[0]))))
    cellOf(`${X}_${Y}`).lakes.push(feat({ r: f.properties.scalerank }, { type: 'MultiPolygon', coordinates: coords }));
}

// Land and sea: the 1:10m land cut to each square, and the square minus that
// land. The map draws land under the country shapes and sea over them, so
// the coast lands where 1:10m puts it whichever way the 1:50m shapes miss.
const landPolys = land10.features.flatMap(f => polys(f.geometry))
  .map(p => poly(p, D.tol, D.digits)).filter(Boolean)
  .map(p => ({ p, bb: bboxOf(p[0]) }));
const tidyPolys = (mp) => mp.map(p => p.map(r => dedupe(rounder(D.digits)(r))).filter(r => r.length >= 4)).filter(p => p.length);
for (let X = 0; X < 360 / CELL; X++) {
  for (let Y = 0; Y < 180 / CELL; Y++) {
    const b = box(X, Y);
    const near = landPolys.filter(({ bb }) => bb[0] <= b[2] && bb[2] >= b[0] && bb[1] <= b[3] && bb[3] >= b[1]).map(x => x.p);
    if (!near.length) continue;   // open sea: the background is already sea
    const rect = [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]];
    const land = pc.intersection(rect, pc.union(...near.map(p => [p])));
    if (!land.length) continue;
    const c = cellOf(`${X}_${Y}`);
    c.land.push(feat({}, { type: 'MultiPolygon', coordinates: tidyPolys(land) }));
    const sea = tidyPolys(pc.difference(rect, land));
    if (sea.length) c.sea.push(feat({}, { type: 'MultiPolygon', coordinates: sea }));
  }
}

// ── write ──────────────────────────────────────────────────────────

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const worldJson = JSON.stringify({ source: 'Natural Earth 5.1.2 (public domain)', cell: CELL, ...world });
writeFileSync(join(OUT, 'world.json'), worldJson);
let total = 0;
const sizes = [];
for (const [key, c] of [...cells].sort()) {
  const json = JSON.stringify({ rivers: fc(c.rivers), lakes: fc(c.lakes), borders: fc(c.borders), land: fc(c.land), sea: fc(c.sea) });
  writeFileSync(join(OUT, `${key}.json`), json);
  total += json.length;
  sizes.push([key, json.length]);
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify(sizes.map(s => s[0])));
sizes.sort((a, b) => b[1] - a[1]);
console.error(`water/world.json ${(worldJson.length / 1024).toFixed(0)} KB; ${sizes.length} squares, ${(total / 1024).toFixed(0)} KB total; biggest ${sizes.slice(0, 5).map(([k, n]) => `${k} ${(n / 1024).toFixed(0)} KB`).join(', ')}; median ${(sizes[sizes.length >> 1][1] / 1024).toFixed(0)} KB`);
await buildFine();
