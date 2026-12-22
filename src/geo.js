// Pure geometry helpers extracted from play.html for unit testing.
// Mirrored inline in play.html — when you edit one, edit both.
//
// The `altitude` concept is a legacy globe.gl term: 0.25 ≈ tiny island,
// 2.5 ≈ Russia-sized. We keep it as an intermediate so the camera-zoom
// curve is tunable separately from the geometry-size estimate.

// Cluster of a feature's "main body": the largest polygon PLUS every other
// polygon whose centroid is within CLUSTER_DEG of it. Keeps archipelago
// nations (Bahamas, Marshall Islands) together for a sensible zoom while
// dropping far-flung dependencies (US Alaska/Hawaii, France's Guiana).
const CLUSTER_DEG = 12;
export function featureCluster(feat) {
  const geo = feat && feat.geometry;
  if (!geo) return null;
  let rings = [];
  if (geo.type === 'Polygon') rings = [geo.coordinates[0]];
  else if (geo.type === 'MultiPolygon') rings = geo.coordinates.map(p => p[0]).filter(r => r && r.length);
  if (!rings.length) return null;
  let main = rings[0], bestArea = -1;
  for (const r of rings) {
    let lo = Infinity, hi = -Infinity, lo2 = Infinity, hi2 = -Infinity;
    for (const [x, y] of r) { if (x < lo) lo = x; if (x > hi) hi = x; if (y < lo2) lo2 = y; if (y > hi2) hi2 = y; }
    const a = (hi - lo) * (hi2 - lo2);
    if (a > bestArea) { bestArea = a; main = r; }
  }
  let mlng = 0, mlat = 0;
  for (const [x, y] of main) { mlng += x; mlat += y; }
  mlng /= main.length; mlat /= main.length;
  const lats = [], lngs = [];
  for (const r of rings) {
    let clng = 0, clat = 0;
    for (const [x, y] of r) { clng += x; clat += y; }
    clng /= r.length; clat /= r.length;
    let dlng = Math.abs(clng - mlng); if (dlng > 180) dlng = 360 - dlng;
    if (Math.hypot(dlng, clat - mlat) <= CLUSTER_DEG) {
      // Unwrapped to the main body's side of the antimeridian: Fiji sits on
      // both, and averaging 178 with -180 put its centre in Africa.
      for (const [x, y] of r) { lngs.push(x - 360 * Math.round((x - mlng) / 360)); lats.push(y); }
    }
  }
  if (!lats.length) for (const [x, y] of main) { lngs.push(x); lats.push(y); }
  if (!lats.length) return null;
  let slng = 0, slat = 0;
  for (let i = 0; i < lats.length; i++) { slng += lngs[i]; slat += lats[i]; }
  const span = Math.max(Math.max(...lats) - Math.min(...lats), lngSpan(lngs));
  const lng = slng / lngs.length;
  return { lat: slat / lats.length, lng: lng - 360 * Math.round(lng / 360), span };
}

// Centroid of the feature's main cluster (see featureCluster).
export function featureCentroid(feat) {
  const c = featureCluster(feat);
  return c ? { lat: c.lat, lng: c.lng } : null;
}

// Span (degrees of the longer axis) of the feature's main cluster.
export function featureSpan(feat) {
  const c = featureCluster(feat);
  return c ? c.span : 8;
}

// Span (degrees) → MapLibre zoom level, tiered by hand so microstates stay
// visible and giant countries still fit. Mirror of play.html spanToZoom.
export function spanToZoom(span) {
  if (span < 0.4)  return 9.0;
  if (span < 1.2)  return 7.8;
  if (span < 2.5)  return 6.2;
  if (span < 5)    return 5.0;
  if (span < 9)    return 4.0;
  if (span < 16)   return 3.4;
  if (span < 28)   return 2.8;
  if (span < 45)   return 2.3;
  return 1.6;
}

// Antimeridian-aware longitude span. Naïve max-min returns ~352° for a
// feature whose geometry crosses the dateline (New Zealand, Fiji, Russia
// in some Natural Earth releases). Real span = 360 - that.
//
// We pick the smaller of (a) the naïve span and (b) the span computed
// after shifting all negative longitudes by +360. That's correct for
// every real country: no country actually spans more than 180°
// longitudinally (the antipode is the wraparound point).
function lngSpan(lngs) {
  const naive = Math.max(...lngs) - Math.min(...lngs);
  if (naive <= 180) return naive;
  const shifted = lngs.map(l => l < 0 ? l + 360 : l);
  return Math.min(naive, Math.max(...shifted) - Math.min(...shifted));
}

// Estimate of the feature's bounding-box size in "altitude units".
// Capped at [0.25, 2.5] — those bounds correspond to the smallest
// (microstates) and largest (Russia) reasonable cases. The cap also
// guards against pathological geometries (empty feature, far-flung
// dependencies pulling the bbox huge).
export function featureAltitude(feat) {
  try {
    const geo = feat && feat.geometry;
    if (!geo) return 1.5;
    let allPts = [];
    if (geo.type === 'Polygon') allPts = geo.coordinates[0];
    else if (geo.type === 'MultiPolygon') {
      for (const poly of geo.coordinates) allPts = allPts.concat(poly[0]);
    }
    if (!allPts.length) return 1.5;
    const lats = allPts.map(p => p[1]);
    const lngs = allPts.map(p => p[0]);
    const spanLat = Math.max(...lats) - Math.min(...lats);
    const spanLngAdj = lngSpan(lngs);
    const span = Math.max(spanLngAdj, spanLat);
    return Math.max(0.25, Math.min(2.5, span / 55));
  } catch { return 1.5; }
}

// Map a feature-altitude estimate to a MapLibre zoom level. Biased
// toward less zoom than mathematically tight — user feedback says
// "further out > too close" because surrounding context (is this near
// an ocean? near other countries?) makes the country recognisable.
//   alt 0.25 → z ~5.0;  alt 1.0 → z ~3.5;  alt 2.5 → z ~1.0
export function altitudeToZoom(alt) {
  const z = 5.0 - alt * 1.5;
  return Math.max(1.0, Math.min(5.0, z));
}

// Natural Earth 5.1.2 draws Morocco over the western two-thirds of Western
// Sahara: Morocco runs down the coast to Mauritania and Western Sahara keeps
// only the strip east of the berm, so El Aaiún sat 170 km outside its own
// country. Egan decided (Dec 2026) to draw it the way most atlases do: Morocco
// stops at the 27°40' line and Western Sahara is the whole territory. Morocco's
// ring leaves that line at one vertex and comes back to it at another; the
// stretch between is the coastal two-thirds, which moves to Western Sahara.
// docs/country-list.md has the why.
const MA_CUT_EAST = '-8.68335,27.656445';
const MA_CUT_WEST = '-13.177393,27.651855';
const vkey = c => c[0] + ',' + c[1];

// Join two rings that share one unbroken run of vertices into one ring
// around both. Returns null if they don't look like that.
function mergeRings(a, b) {
  const open = r => (vkey(r[0]) === vkey(r[r.length - 1]) ? r.slice(0, -1) : r.slice());
  a = open(a); b = open(b);
  const inB = new Set(b.map(vkey)), inA = new Set(a.map(vkey));
  const n = a.length, m = b.length;
  const s = a.findIndex((c, i) => inB.has(vkey(c)) && !inB.has(vkey(a[(i + 1) % n])));
  if (s < 0) return null;
  const pathA = [a[s]];
  let i = (s + 1) % n;
  while (!inB.has(vkey(a[i]))) { pathA.push(a[i]); i = (i + 1) % n; if (i === s) return null; }
  pathA.push(a[i]);
  const bStart = b.findIndex(c => vkey(c) === vkey(a[i]));
  const bEnd = b.findIndex(c => vkey(c) === vkey(a[s]));
  if (bStart < 0 || bEnd < 0) return null;
  const step = inA.has(vkey(b[(bStart + 1) % m])) ? m - 1 : 1;
  const pathB = [];
  for (let j = (bStart + step) % m; j !== bEnd; j = (j + step) % m) {
    if (inA.has(vkey(b[j]))) return null;
    pathB.push(b[j]);
    if (pathB.length > m) return null;
  }
  const ring = pathA.concat(pathB);
  ring.push(ring[0].slice());
  return ring;
}

function patchWesternSahara(features) {
  const ma = features.find(f => f && f.properties && f.properties.ADMIN === 'Morocco');
  const ws = features.find(f => f && f.properties && f.properties.ADMIN === 'Western Sahara');
  if (!ma || !ws || !ma.geometry || !ws.geometry) return;
  if (ma.geometry.type !== 'Polygon' || ws.geometry.type !== 'Polygon') return;
  const r = ma.geometry.coordinates[0];
  const east = r.findIndex(c => vkey(c) === MA_CUT_EAST);
  const west = r.findIndex(c => vkey(c) === MA_CUT_WEST);
  if (east < 0 || west <= east) return;
  const south = r.slice(east, west + 1);
  south.push(south[0].slice());
  const merged = mergeRings(ws.geometry.coordinates[0], south);
  if (!merged) return;
  ma.geometry.coordinates = [r.slice(0, east + 1).concat(r.slice(west))];
  ws.geometry.coordinates = [merged];
}

// Natural Earth 1:50m draws Vatican City about 1 km west of where it is
// (over the Janiculum, not St Peter's), and cuts the matching hole out of
// Italy. The reveal then put the Vatican star outside the lit shape. This
// swaps in the real outline, traced from the city walls and St Peter's
// Square, as Vatican's shape and as Italy's hole. Runs once on load; any
// feature that doesn't look as expected is left alone.
const NE_VATICAN_FIRST = [12.43916, 41.898389];
const VATICAN_RING = [
  [12.4583, 41.9022], [12.4579, 41.9033], [12.4566, 41.9043], [12.4560, 41.9068],
  [12.4530, 41.9074], [12.4500, 41.9072], [12.4475, 41.9066], [12.4460, 41.9055],
  [12.4457, 41.9030], [12.4470, 41.9013], [12.4490, 41.9004], [12.4530, 41.9002],
  [12.4560, 41.9010], [12.4583, 41.9022],
];
// Twice the signed area; the sign gives the winding.
function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a;
}
// The new outline, wound the same way as the ring it replaces, so a shell
// stays a shell and Italy's hole stays a hole.
function vaticanLike(old) {
  const ring = VATICAN_RING.map(c => c.slice());
  return Math.sign(ringArea(ring)) === Math.sign(ringArea(old)) ? ring : ring.reverse();
}
function isNeVaticanRing(r) {
  return Array.isArray(r) && r[0] && r[0][0] === NE_VATICAN_FIRST[0] && r[0][1] === NE_VATICAN_FIRST[1];
}
export function patchShapes(features) {
  for (const f of features || []) {
    const p = f && f.properties, g = f && f.geometry;
    if (!p || !g) continue;
    if (p.ADMIN === 'Vatican' && g.type === 'Polygon' && isNeVaticanRing(g.coordinates[0])) {
      g.coordinates = [vaticanLike(g.coordinates[0])];
    }
    if (p.ADMIN === 'Italy' && g.type === 'MultiPolygon') {
      for (const poly of g.coordinates) {
        for (let i = 1; i < poly.length; i++) {
          if (isNeVaticanRing(poly[i])) poly[i] = vaticanLike(poly[i]);
        }
      }
    }
  }
  if (features) patchWesternSahara(features);
  return features;
}
