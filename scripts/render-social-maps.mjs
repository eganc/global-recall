// Renders the picture for the daily Bluesky post's link card: a world map with
// yesterday's ten in amber, numbered in question order. One PNG per post day, named for
// the day it goes out with (social/222.png shows Daily #221's ten).
//
// wrangler.jsonc runs this as its build step, so every deploy (Workers Builds
// on main, and each PR preview) renders the next DAYS days into social/, which
// is gitignored and uploaded with the assets. worker/index.js 404s /social/
// for the public, because a file for tomorrow shows today's ten; the cron
// reads it through the assets binding. If no deploy happens for DAYS days the
// post falls back to the link card.
//
//   node scripts/render-social-maps.mjs [fromDay] [days]

import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { geoEqualEarth, geoPath, geoCentroid, geoArea } from 'd3-geo';
import { Resvg } from '@resvg/resvg-js';
import { norm, getDailyNumber } from '../src/core.js';
import { dailyNames } from '../src/social.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'social');
const DAYS = 60;
export const W = 1200, H = 628; // a Bluesky link card's 1.91:1, so nothing is cropped

const C = { bg: '#140d08', ocean: '#6f9fc0', land: '#eedfbd', border: '#b89f78',
  hi: '#f59e0b', hiBorder: '#7a3f00', dot: '#1b1209', title: '#fff', brand: '#f2a93b' };

// Canonical name -> Natural Earth feature, through RAW's aliases (which
// include each shape's ADMIN name), the same way the game finds them.
export function shapesByName() {
  const html = readFileSync(join(ROOT, 'play.html'), 'utf8');
  const RAW = eval(html.match(/const RAW = (\[[\s\S]*?\n\]);/)[1]);
  const geo = JSON.parse(readFileSync(join(ROOT, 'test-fixtures', 'ne_50m_admin_0_countries.geojson'), 'utf8'));
  const byAdmin = new Map(geo.features.map(f => [norm(f.properties.ADMIN), f]));
  const map = new Map();
  for (const [canonical, aliases] of RAW) {
    const f = [canonical, ...aliases].map(n => byAdmin.get(norm(n))).find(Boolean);
    if (f) map.set(canonical, f);
  }
  return { map, features: geo.features.filter(f => f.properties.ADMIN !== 'Antarctica') };
}

export function mapSvg(setDay, names, shapes, font) {
  const { map, features } = shapes;
  const proj = geoEqualEarth().fitExtent([[40, 84], [W - 40, H - 18]], { type: 'FeatureCollection', features });
  const path = geoPath(proj);
  const sel = names.map(n => map.get(n)).filter(Boolean);
  const land = features.map(f => path(f)).join('');
  const hi = sel.map(f => path(f)).join('');

  // Numbered markers sit up and to the right of each country on a short
  // leader, so they don't cover the shape. Tiny countries also get a ring.
  const pts = names.map((n, i) => {
    const f = map.get(n);
    if (!f) return null;
    const [cx, cy] = proj(geoCentroid(f));
    return { cx, cy, x: cx + 20, y: cy - 20, i, small: geoArea(f) < 3e-4 };
  }).filter(Boolean);
  for (let k = 0; k < 60; k++) for (const a of pts) for (const b of pts) {
    if (a === b) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
    if (d < 30) { const m = (30 - d) / 2; a.x -= dx / d * m; a.y -= dy / d * m; }
  }
  const marks = pts.map(p =>
    (p.small ? `<circle cx="${p.cx}" cy="${p.cy}" r="7" fill="none" stroke="${C.hi}" stroke-width="2.5"/>` : '') +
    `<line x1="${p.cx}" y1="${p.cy}" x2="${p.x}" y2="${p.y}" stroke="${C.dot}" stroke-width="2"/>` +
    `<circle cx="${p.x}" cy="${p.y}" r="12" fill="${C.dot}" stroke="${C.hi}" stroke-width="2.5"/>` +
    `<text x="${p.x}" y="${p.y + 5}" text-anchor="middle" font-family="${font}" font-size="15" fill="#fff">${p.i + 1}</text>`).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${C.bg}"/>
<path d="${path({ type: 'Sphere' })}" fill="${C.ocean}"/>
<path d="${land}" fill="${C.land}" stroke="${C.border}" stroke-width=".5"/>
<path d="${hi}" fill="${C.hi}" stroke="${C.hiBorder}" stroke-width=".8"/>
${marks}
<text x="34" y="54" font-family="${font}" font-size="30" letter-spacing="3" fill="${C.title}">DAILY #${setDay} · YESTERDAY'S TEN</text>
<text x="${W - 34}" y="54" text-anchor="end" font-family="${font}" font-size="22" letter-spacing="2" fill="${C.brand}">GLOBALRECALL.APP</text>
</svg>`;
}

function main() {
  const from = Number(process.argv[2]) || getDailyNumber();
  const days = Number(process.argv[3]) || DAYS;
  const shapes = shapesByName();
  const fontFile = join(ROOT, 'scripts', 'fonts', 'SpaceGrotesk-Bold.ttf');
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  for (let day = from; day < from + days; day++) {
    const svg = mapSvg(day - 1, dailyNames(day - 1), shapes, 'Space Grotesk');
    const png = new Resvg(svg, { font: { fontFiles: [fontFile], loadSystemFonts: false, defaultFontFamily: 'Space Grotesk' } })
      .render().asPng();
    writeFileSync(join(OUT, `${day}.png`), png);
  }
  process.stdout.write(`social: rendered #${from}..#${from + days - 1}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
