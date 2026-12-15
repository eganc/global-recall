// Pin Drop geometry and scoring. Mirrored inline in play.html ("Mirror of
// src/pin.js") — when you edit one, edit both.
//
// Pin Drop asks "where is X?" and the player taps the globe. Each pin is
// worth up to 100, split in two halves:
//
//   50  for landing in the right country,
//   +50 for closeness to its capital, losing 1 for every 20 km.
//
// A pin in the wrong country gets up to 25 for being close, losing the same
// 1 per 20 km from the border. So the right country (50+) always beats the
// wrong one (25 at most), aiming for Ottawa beats tapping Vancouver, and a
// perfect Daily is 1,000. Distance-to-border rather than to the centroid for
// misses, so a tap just over the Russian border isn't punished for Russia
// being enormous.

export const PIN_MAX = 100;
export const PIN_COUNTRY_PTS = 50;
export const PIN_CAPITAL_PTS = 50;
export const PIN_NEAR_PTS = 25;
export const PIN_KM_PER_PT = 20;
// Within this many km of the border still counts as the right country.
// Mostly for microstates, which are smaller than a fingertip at any sane zoom.
export const PIN_GRACE_KM = 20;
// A found pin this close to the capital is a capital hit (🎯, 45+ bonus).
export const PIN_CAPITAL_KM = 100;

const EARTH_KM = 6371;
const toR = Math.PI / 180;

function wrapLng(d) {
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * toR, dLng = (lng2 - lng1) * toR;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function polygonsOf(feat) {
  const geo = feat && feat.geometry;
  if (!geo) return [];
  if (geo.type === 'Polygon') return [geo.coordinates];
  if (geo.type === 'MultiPolygon') return geo.coordinates;
  return [];
}

// Cached per feature: the bounding box of every polygon, so the "which
// country did I tap?" scan over 200 features skips almost all of them.
function bboxes(feat) {
  if (feat._pinBoxes) return feat._pinBoxes;
  const boxes = polygonsOf(feat).map(poly => {
    let w = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
    for (const [x, y] of poly[0] || []) {
      if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y;
    }
    return { w, e, s, n };
  });
  Object.defineProperty(feat, '_pinBoxes', { value: boxes, enumerable: false });
  return boxes;
}

function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Is the point inside the feature? Holes respected. Natural Earth already
// splits geometry at the antimeridian, so plain lng/lat ray casting holds.
export function pointInFeature(feat, lng, lat) {
  const polys = polygonsOf(feat);
  const boxes = bboxes(feat);
  for (let p = 0; p < polys.length; p++) {
    const b = boxes[p];
    if (lng < b.w || lng > b.e || lat < b.s || lat > b.n) continue;
    const poly = polys[p];
    if (!inRing(poly[0], lng, lat)) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) if (inRing(poly[h], lng, lat)) { inHole = true; break; }
    if (!inHole) return true;
  }
  return false;
}

// Distance from the point to the feature's nearest edge, plus where that
// nearest point is (for drawing the miss line). Zero when inside.
//
// The nearest segment is found in a flat projection centred on the tap
// (longitude scaled by cos(lat)), which is accurate where it matters: up
// close. The reported km is then measured properly with haversine, so a
// 4,000 km miss reads as 4,000 km and not a projection artefact.
export function distanceToFeature(feat, lng, lat) {
  if (pointInFeature(feat, lng, lat)) return { km: 0, nearest: { lng, lat } };
  const k = Math.max(Math.cos(lat * toR), 0.01);
  let best = Infinity, bx = 0, by = 0;
  for (const poly of polygonsOf(feat)) {
    for (const ring of poly) {
      for (let i = 0; i < ring.length - 1; i++) {
        const ax = wrapLng(ring[i][0] - lng) * k, ay = ring[i][1] - lat;
        const cx = wrapLng(ring[i + 1][0] - lng) * k, cy = ring[i + 1][1] - lat;
        const dx = cx - ax, dy = cy - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 ? -(ax * dx + ay * dy) / len2 : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const px = ax + t * dx, py = ay + t * dy;
        const d2 = px * px + py * py;
        if (d2 < best) { best = d2; bx = px; by = py; }
      }
    }
  }
  if (best === Infinity) return { km: Infinity, nearest: null };
  const nearest = { lng: wrapLng(lng + bx / k), lat: lat + by };
  return { km: haversineKm(lat, lng, nearest.lat, nearest.lng), nearest };
}

// One pin's points, from its distance to the country's border (0 inside)
// and to the capital.
export function pinScore(borderKm, capitalKm) {
  if (borderKm <= PIN_GRACE_KM) {
    const bonus = isFinite(capitalKm) ? Math.round(PIN_CAPITAL_PTS - capitalKm / PIN_KM_PER_PT) : 0;
    return PIN_COUNTRY_PTS + Math.max(0, bonus);
  }
  if (!isFinite(borderKm)) return 0;
  return Math.max(0, Math.round(PIN_NEAR_PTS - borderKm / PIN_KM_PER_PT));
}

// Four bands for the result line, the recap and the share grid.
export function pinBand(borderKm, capitalKm) {
  if (borderKm <= PIN_GRACE_KM) return capitalKm <= PIN_CAPITAL_KM ? 'capital' : 'found';
  return pinScore(borderKm, capitalKm) > 0 ? 'near' : 'missed';
}
export function pinFound(band) { return band === 'capital' || band === 'found'; }
export const PIN_BAND_EMOJI = { capital: '🎯', found: '🟩', near: '🟨', missed: '🟥' };

// Which of these countries contains the point? First hit wins; null = sea.
export function countryAt(list, lng, lat) {
  for (const c of list) if (c.feat && pointInFeature(c.feat, lng, lat)) return c;
  return null;
}

// The miss line from a to b ({lng, lat}), as LineString coordinates along
// the great circle: the short way round, the way the km is measured. A
// straight two-point line goes the long way when the two ends straddle the
// antimeridian (a pin east of the dateline, Majuro west of it), so the arc
// is sampled every ~2° and each longitude is unwrapped against the last,
// running past ±180 rather than jumping back; MapLibre draws that across.
export function pinArc(a, b) {
  const la1 = a.lat * toR, lo1 = a.lng * toR, la2 = b.lat * toR, lo2 = b.lng * toR;
  const x1 = Math.cos(la1) * Math.cos(lo1), y1 = Math.cos(la1) * Math.sin(lo1), z1 = Math.sin(la1);
  const x2 = Math.cos(la2) * Math.cos(lo2), y2 = Math.cos(la2) * Math.sin(lo2), z2 = Math.sin(la2);
  const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
  const ang = Math.acos(dot);
  const n = Math.max(1, Math.ceil(ang / toR / 2));
  const sinA = Math.sin(ang);
  const out = [];
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let x, y, z;
    if (sinA < 1e-9) { x = x1; y = y1; z = z1; }
    else {
      const s1 = Math.sin((1 - t) * ang) / sinA, s2 = Math.sin(t * ang) / sinA;
      x = s1 * x1 + s2 * x2; y = s1 * y1 + s2 * y2; z = s1 * z1 + s2 * z2;
    }
    // The ends are pinned exactly; only the far one may run past ±180.
    let lng = i === 0 ? a.lng : i === n ? b.lng : Math.atan2(y, x) / toR;
    const lat = i === 0 ? a.lat : i === n ? b.lat : Math.atan2(z, Math.hypot(x, y)) / toR;
    if (i > 0) lng = prev + wrapLng(lng - prev);
    out.push([lng, lat]);
    prev = lng;
  }
  return out;
}
