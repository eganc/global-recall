// Builds vendor/: our own copies of MapLibre and the country shapes, so the
// game's first load depends on one host instead of three. wrangler.jsonc runs
// this on every deploy and preview; scripts/cap-copy.mjs runs it into www/ for
// the store apps. vendor/ is gitignored.
//
// The version is in each file name because the Worker tells browsers to keep
// /vendor/ files forever. Changing what's in one means changing its name, here
// and in play.html and sw.js (src/load.test.js checks they agree).

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAPLIBRE = '5.6.0';
const ML = join(ROOT, 'node_modules', 'maplibre-gl');

// The only country properties play.html reads. Dropping the other 160 or so
// takes about a fifth off the download.
const PROPS = ['ADMIN', 'NAME', 'NAME_LONG', 'FORMAL_EN', 'NAME_ALT', 'SUBREGION'];
function shapes() {
  const src = JSON.parse(readFileSync(join(ROOT, 'test-fixtures', 'ne_50m_admin_0_countries.geojson'), 'utf8'));
  return JSON.stringify({
    type: src.type,
    features: src.features.map(f => ({
      type: f.type,
      properties: Object.fromEntries(PROPS.map(k => [k, f.properties[k]])),
      geometry: f.geometry,
    })),
  });
}

export const VENDOR = [
  { name: `maplibre-gl-${MAPLIBRE}.js`, make: () => readFileSync(join(ML, 'dist', 'maplibre-gl.js')) },
  { name: `maplibre-gl-${MAPLIBRE}.css`, make: () => readFileSync(join(ML, 'dist', 'maplibre-gl.css')) },
  { name: 'countries-50m-5.1.2.json', make: shapes },
];

export function buildVendor(out) {
  const { version } = JSON.parse(readFileSync(join(ML, 'package.json'), 'utf8'));
  if (version !== MAPLIBRE) throw new Error(`vendor: installed MapLibre is ${version}, expected ${MAPLIBRE}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const f of VENDOR) writeFileSync(join(out, f.name), f.make());
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildVendor(join(ROOT, 'vendor'));
