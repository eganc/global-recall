// Builds www/ for the Capacitor shells. play.html stays the single source of
// truth; this copies it to www/index.html and builds www/vendor/ (MapLibre and
// the country shapes) beside it, so the store apps start with no network.
// Service workers don't run in the iOS shell, so there's no cache to fall
// back on there.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildVendor } from './vendor.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WWW = join(ROOT, 'www');
rmSync(WWW, { recursive: true, force: true });
mkdirSync(join(WWW, 'icons'), { recursive: true });

let html = readFileSync(join(ROOT, 'play.html'), 'utf8');

// No web analytics in the store apps: the beacon would report capacitor://localhost
// hits, and the store privacy labels say the apps collect nothing.
html = html.replace(/<!-- Cloudflare Web Analytics[^]*?<\/script>\n/, '');
if (html.includes('cloudflareinsights')) throw new Error('cap-copy: failed to strip the analytics beacon');

writeFileSync(join(WWW, 'index.html'), html);
buildVendor(join(WWW, 'vendor'));
cpSync(join(ROOT, 'water'), join(WWW, 'water'), { recursive: true });
for (const f of ['sw.js', 'manifest.json']) cpSync(join(ROOT, f), join(WWW, f));
for (const f of readdirSync(join(ROOT, 'icons'))) {
  if (/\.(png|svg|woff2)$/.test(f)) cpSync(join(ROOT, 'icons', f), join(WWW, 'icons', f));
}
console.error(`cap-copy: www/ built with local MapLibre and country shapes`);
