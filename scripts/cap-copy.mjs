// Builds www/ for the Capacitor shells. play.html stays the single source of
// truth; this copies it to www/index.html and points it at local copies of
// MapLibre and the country shapes, so the store apps start with no network.
// Service workers don't run in the iOS shell, so there's no cache to fall
// back on there. The web build keeps loading from the CDNs.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WWW = join(ROOT, 'www');
const ML = join(ROOT, 'node_modules', 'maplibre-gl', 'dist');
const GEOJSON = join(ROOT, 'test-fixtures', 'ne_50m_admin_0_countries.geojson');

const MAPLIBRE_VERSION = JSON.parse(
  readFileSync(join(ROOT, 'node_modules', 'maplibre-gl', 'package.json'), 'utf8')).version;

rmSync(WWW, { recursive: true, force: true });
mkdirSync(join(WWW, 'icons'), { recursive: true });
mkdirSync(join(WWW, 'vendor'), { recursive: true });

let html = readFileSync(join(ROOT, 'play.html'), 'utf8');

// Fail loudly rather than ship a build that quietly still needs the network.
function swap(from, to) {
  if (!html.includes(from)) throw new Error(`cap-copy: expected to find ${from} in play.html`);
  html = html.split(from).join(to);
}
const cdn = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/`;
swap(`${cdn}maplibre-gl.js`, 'vendor/maplibre-gl.js');
swap(`${cdn}maplibre-gl.css`, 'vendor/maplibre-gl.css');
// Local shapes go first in loadGeoJSON's list; the CDN entries stay as fallbacks.
// No web analytics in the store apps: the beacon would report capacitor://localhost
// hits, and the store privacy labels say the apps collect nothing.
html = html.replace(/<!-- Cloudflare Web Analytics[^]*?<\/script>\n/, '');
if (html.includes('cloudflareinsights')) throw new Error('cap-copy: failed to strip the analytics beacon');
swap('  const urls = [\n', "  const urls = [\n    'vendor/ne_50m_admin_0_countries.geojson',\n");

writeFileSync(join(WWW, 'index.html'), html);
cpSync(join(ML, 'maplibre-gl.js'), join(WWW, 'vendor', 'maplibre-gl.js'));
cpSync(join(ML, 'maplibre-gl.css'), join(WWW, 'vendor', 'maplibre-gl.css'));
cpSync(GEOJSON, join(WWW, 'vendor', 'ne_50m_admin_0_countries.geojson'));
cpSync(join(ROOT, 'water'), join(WWW, 'water'), { recursive: true });
for (const f of ['sw.js', 'manifest.json']) cpSync(join(ROOT, f), join(WWW, f));
for (const f of readdirSync(join(ROOT, 'icons'))) {
  if (/\.(png|svg|woff2)$/.test(f)) cpSync(join(ROOT, 'icons', f), join(WWW, 'icons', f));
}
console.error(`cap-copy: www/ built with MapLibre ${MAPLIBRE_VERSION} and local country shapes`);
