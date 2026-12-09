// Builds canada.json, the Canada pack for Pin Drop: the 13 provinces and
// territories with their capitals, the big cities, and the lakes and seas a
// grade 9 class learns (Ontario CGC1W). Run it again only to change the pack:
//
//   node scripts/build-canada.mjs <dir with Natural Earth 5.1.2 geojson>
//
// It needs ne_50m_admin_1_states_provinces (and its _lines), ne_50m_lakes and
// ne_50m_geography_marine_polys from github.com/nvkelso/natural-earth-vector
// (public domain, the same source as the country shapes). Cities and capitals
// are listed by hand below, so the pack doesn't depend on a populated-places
// file's idea of where a city's centre is.
//
// Ids are short and stable: a class's set of ten is seeded from them, so
// renaming one changes which ten a class code deals out that day.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NE = process.argv[2];
if (!NE) { console.error('usage: node scripts/build-canada.mjs <natural-earth-geojson-dir>'); process.exit(1); }
const load = (f) => JSON.parse(readFileSync(join(NE, `${f}.geojson`), 'utf8')).features;

// [id, postal code in Natural Earth, French name, capital, capital FR, lat, lng]
const PROVINCES = [
  ['bc', 'BC', 'Colombie-Britannique', 'Victoria', 'Victoria', 48.4284, -123.3656],
  ['ab', 'AB', 'Alberta', 'Edmonton', 'Edmonton', 53.5461, -113.4938],
  ['sk', 'SK', 'Saskatchewan', 'Regina', 'Regina', 50.4452, -104.6189],
  ['mb', 'MB', 'Manitoba', 'Winnipeg', 'Winnipeg', 49.8951, -97.1384],
  ['on', 'ON', 'Ontario', 'Toronto', 'Toronto', 43.6532, -79.3832],
  ['qc', 'QC', 'Québec', 'Quebec City', 'Québec', 46.8139, -71.2080],
  ['nb', 'NB', 'Nouveau-Brunswick', 'Fredericton', 'Fredericton', 45.9636, -66.6431],
  ['ns', 'NS', 'Nouvelle-Écosse', 'Halifax', 'Halifax', 44.6488, -63.5752],
  ['pe', 'PE', 'Île-du-Prince-Édouard', 'Charlottetown', 'Charlottetown', 46.2382, -63.1311],
  ['nl', 'NL', 'Terre-Neuve-et-Labrador', "St. John's", "St. John's", 47.5615, -52.7126],
  ['yt', 'YT', 'Yukon', 'Whitehorse', 'Whitehorse', 60.7212, -135.0568],
  ['nt', 'NT', 'Territoires du Nord-Ouest', 'Yellowknife', 'Yellowknife', 62.4540, -114.3718],
  ['nu', 'NU', 'Nunavut', 'Iqaluit', 'Iqaluit', 63.7467, -68.5170],
];
// English names the shapes file spells differently, and extra spellings to accept.
const PROV_EN = { qc: 'Quebec' };
const PROV_ALIASES = {
  bc: ['BC', 'B.C.'], pe: ['PEI', 'P.E.I.'], nl: ['Newfoundland', 'Labrador', 'NL'],
  nt: ['NWT', 'N.W.T.', 'Northwest Territory', 'Territoires du Nord Ouest'], qc: ['Québec'],
  ns: ['NS'], nb: ['NB'], yt: ['Yukon Territory'],
};

// [id, English, French, lat, lng]. The biggest metro areas, every capital,
// and a few northern and resource towns a class should be able to place.
const CITIES = [
  ['ott', 'Ottawa', 'Ottawa', 45.4215, -75.6972],
  ['tor', 'Toronto', 'Toronto', 43.6532, -79.3832],
  ['mtl', 'Montreal', 'Montréal', 45.5019, -73.5674],
  ['van', 'Vancouver', 'Vancouver', 49.2827, -123.1207],
  ['cgy', 'Calgary', 'Calgary', 51.0447, -114.0719],
  ['edm', 'Edmonton', 'Edmonton', 53.5461, -113.4938],
  ['wpg', 'Winnipeg', 'Winnipeg', 49.8951, -97.1384],
  ['qcc', 'Quebec City', 'Québec', 46.8139, -71.2080],
  ['ham', 'Hamilton', 'Hamilton', 43.2557, -79.8711],
  ['kit', 'Kitchener', 'Kitchener', 43.4516, -80.4925],
  ['lon', 'London', 'London', 42.9849, -81.2453],
  ['hfx', 'Halifax', 'Halifax', 44.6488, -63.5752],
  ['vic', 'Victoria', 'Victoria', 48.4284, -123.3656],
  ['sas', 'Saskatoon', 'Saskatoon', 52.1332, -106.6700],
  ['reg', 'Regina', 'Regina', 50.4452, -104.6189],
  ['sjn', "St. John's", "St. John's", 47.5615, -52.7126],
  ['wsr', 'Windsor', 'Windsor', 42.3149, -83.0364],
  ['kel', 'Kelowna', 'Kelowna', 49.8880, -119.4960],
  ['kgn', 'Kingston', 'Kingston', 44.2312, -76.4860],
  ['tby', 'Thunder Bay', 'Thunder Bay', 48.3809, -89.2477],
  ['sud', 'Sudbury', 'Grand Sudbury', 46.4917, -80.9930],
  ['she', 'Sherbrooke', 'Sherbrooke', 45.4042, -71.8929],
  ['tro', 'Trois-Rivières', 'Trois-Rivières', 46.3430, -72.5430],
  ['sag', 'Saguenay', 'Saguenay', 48.4280, -71.0686],
  ['mon', 'Moncton', 'Moncton', 46.0878, -64.7782],
  ['sjb', 'Saint John', 'Saint John', 45.2733, -66.0633],
  ['fre', 'Fredericton', 'Fredericton', 45.9636, -66.6431],
  ['cha', 'Charlottetown', 'Charlottetown', 46.2382, -63.1311],
  ['whi', 'Whitehorse', 'Whitehorse', 60.7212, -135.0568],
  ['yel', 'Yellowknife', 'Yellowknife', 62.4540, -114.3718],
  ['iqa', 'Iqaluit', 'Iqaluit', 63.7467, -68.5170],
  ['chu', 'Churchill', 'Churchill', 58.7684, -94.1650],
  ['pge', 'Prince George', 'Prince George', 53.9171, -122.7497],
  ['fmm', 'Fort McMurray', 'Fort McMurray', 56.7268, -111.3790],
  ['inu', 'Inuvik', 'Inuvik', 68.3607, -133.7230],
  ['let', 'Lethbridge', 'Lethbridge', 49.6956, -112.8451],
];
const CITY_ALIASES = { mtl: ['Montréal'], qcc: ['Quebec', 'Québec City', 'Ville de Québec'], sud: ['Greater Sudbury'], tro: ['Trois Rivieres'], sjn: ['St Johns', 'Saint Johns'] };

// [id, Natural Earth name, file, English, French]
const WATER = [
  ['hud', 'Hudson Bay', 'marine', 'Hudson Bay', "Baie d'Hudson"],
  ['jam', 'James Bay', 'marine', 'James Bay', 'Baie James'],
  ['ung', 'Ungava Bay', 'marine', 'Ungava Bay', "Baie d'Ungava"],
  ['hst', 'Hudson Strait', 'marine', 'Hudson Strait', "Détroit d'Hudson"],
  ['gsl', 'Gulf of Saint Lawrence', 'marine', 'Gulf of St. Lawrence', 'Golfe du Saint-Laurent'],
  ['fun', 'Bay of Fundy', 'marine', 'Bay of Fundy', 'Baie de Fundy'],
  ['bea', 'Beaufort Sea', 'marine', 'Beaufort Sea', 'Mer de Beaufort'],
  ['baf', 'Baffin Bay', 'marine', 'Baffin Bay', 'Baie de Baffin'],
  ['lab', 'Labrador Sea', 'marine', 'Labrador Sea', 'Mer du Labrador'],
  ['sup', 'Lake Superior', 'lakes', 'Lake Superior', 'Lac Supérieur'],
  ['hur', 'Lake Huron', 'lakes', 'Lake Huron', 'Lac Huron'],
  ['eri', 'Lake Erie', 'lakes', 'Lake Erie', 'Lac Érié'],
  ['ont', 'Lake Ontario', 'lakes', 'Lake Ontario', 'Lac Ontario'],
  ['wpl', 'Lake Winnipeg', 'lakes', 'Lake Winnipeg', 'Lac Winnipeg'],
  ['gbl', 'Great Bear Lake', 'lakes', 'Great Bear Lake', "Grand lac de l'Ours"],
  ['gsl2', 'Great Slave Lake', 'lakes', 'Great Slave Lake', 'Grand lac des Esclaves'],
  ['ath', 'Lake Athabasca', 'lakes', 'Lake Athabasca', 'Lac Athabasca'],
];
const WATER_ALIASES = { gsl: ['Gulf of Saint Lawrence', 'Gulf of the St. Lawrence'], baf: ['Mer de Baffin'] };

// ── geometry ───────────────────────────────────────────────────────────
const r3 = (n) => Math.round(n * 1000) / 1000;
function dp(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-12;
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
// A closed ring starts and ends on the same point, which gives the plain
// algorithm a zero-length base line, so split it at the far side first.
function dpRing(ring, tol) {
  const n = ring.length - 1, half = Math.floor(n / 2);
  if (n < 6) return ring;
  const a = dp(ring.slice(0, half + 1), tol), b = dp(ring.slice(half), tol);
  return [...a, ...b.slice(1)];
}
function ringArea(r) {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return Math.abs(s / 2);
}
// Simplify to ~2 km and drop islands under ~0.02 sq degrees: enough for a
// tap test and an outline, at a fraction of the bytes (Nunavut alone is
// 7,000 points at full detail).
function simplify(geom, tol = 0.02, minArea = 0.02) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  const out = [];
  for (const poly of polys) {
    if (ringArea(poly[0]) < minArea) continue;
    const rings = poly.map(r => dpRing(r, tol).map(([x, y]) => [r3(x), r3(y)])).filter(r => r.length >= 4);
    if (rings.length && rings[0].length >= 4) out.push(rings.filter((r, i) => i === 0 || r.length >= 4));
  }
  if (!out.length) throw new Error(`simplify dropped every polygon (${polys.length} in, largest ${Math.max(...polys.map(p => ringArea(p[0]))).toFixed(4)})`);
  return out.length === 1 ? { type: 'Polygon', coordinates: out[0] } : { type: 'MultiPolygon', coordinates: out };
}

const adm = load('ne_50m_admin_1_states_provinces').filter(f => f.properties.admin === 'Canada');
const lakes = load('ne_50m_lakes');
const marine = load('ne_50m_geography_marine_polys');

const prov = PROVINCES.map(([id, postal, fr, cap, capFr, lat, lng]) => {
  const f = adm.find(x => x.properties.postal === postal);
  if (!f) throw new Error(`no shape for ${postal}`);
  const en = PROV_EN[id] || f.properties.name;
  return { id, en, fr, aliases: PROV_ALIASES[id] || [], cap: { en: cap, fr: capFr, lat, lng }, geom: simplify(f.geometry) };
});
const water = WATER.map(([id, ne, file, en, fr]) => {
  const f = (file === 'lakes' ? lakes : marine).find(x => x.properties.name === ne);
  if (!f) throw new Error(`no shape for ${ne}`);
  return { id, en, fr, aliases: WATER_ALIASES[id] || [], geom: simplify(f.geometry, 0.02, 0.005) };
});
// The borders between provinces, drawn on the map during a pack run. The
// polygons' own outlines would redraw every coastline too.
const lines = load('ne_50m_admin_1_states_provinces_lines')
  .filter(f => f.properties.ADM0_A3 === 'CAN' && f.geometry.type === 'LineString')
  .map(f => dp(f.geometry.coordinates, 0.02).map(([x, y]) => [r3(x), r3(y)]));
// The country shapes are solid over inland water, so the Great Lakes and the
// big northern lakes don't show. Draw them back in during a pack run: every
// Natural Earth lake in the Canada box over ~0.1 sq degrees, Michigan included.
const drawLakes = lakes
  .filter(f => {
    const g = f.geometry, polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    const [x, y] = polys[0][0][0];
    return x > -141 && x < -52 && y > 41 && y < 84 && polys.some(p => ringArea(p[0]) > 0.1);
  })
  .map(f => simplify(f.geometry, 0.02, 0.02));
const city = CITIES.map(([id, en, fr, lat, lng]) => ({ id, en, fr, aliases: CITY_ALIASES[id] || [], lat, lng }));

const out = { v: 1, source: 'Natural Earth 5.1.2 (public domain); capitals and cities listed by hand', prov, city, water, lines, lakes: drawLakes };
const path = join(ROOT, 'canada.json');
writeFileSync(path, JSON.stringify(out));
console.error(`canada.json: ${prov.length} provinces/territories, ${city.length} cities, ${water.length} lakes and seas, ${drawLakes.length} lakes drawn, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`);
