// Renders the picture for the daily Bluesky post's link card: a blank globe
// with the day's first question over it ("WHERE IS SOUTH KOREA?"), the same
// question the home page opens on, so it's clear what tapping gets you. The
// globe turns a different way each day, unrelated to where the answer is.
// One PNG per day, social/<day>.png.
//
// wrangler.jsonc runs this as its build step, so every deploy (Workers Builds
// on main, and each PR preview) renders the next DAYS days into social/, which
// is gitignored and uploaded with the assets. worker/index.js 404s /social/
// for the public, because tomorrow's file names tomorrow's question; the cron
// reads it through the assets binding. If no deploy happens for DAYS days the
// post falls back to the link card.
//
//   node scripts/render-social-maps.mjs [fromDay] [days]

import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { geoOrthographic, geoPath, geoGraticule10 } from 'd3-geo';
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

const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');

// How the globe faces on a given day: a longitude that walks round the
// world day by day, never aimed at the answer.
export const globeRotation = day => [-((day * 47) % 360) + 180, -18];

export function mapSvg(day, first, shapes, font) {
  const { features } = shapes;
  const R = 330, cx = W / 2, cy = H / 2 + 170;
  const proj = geoOrthographic().rotate(globeRotation(day)).translate([cx, cy]).scale(R).clipAngle(90);
  const path = geoPath(proj);
  const land = features.map(f => path(f)).filter(Boolean).join('');
  // The question, in a panel like the game's, sized so the longest names
  // ("Saint Vincent and the Grenadines") still fit on one line.
  const q = `${first.toUpperCase()}?`;
  const size = Math.min(64, Math.floor(1000 / (q.length * 0.64)));
  const pw = Math.min(W - 120, Math.max(560, Math.round(q.length * size * 0.64) + 80)), ph = 64 + size + 34;
  const px = (W - pw) / 2, py = H - ph - 40;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
<radialGradient id="glow" cx="${cx}" cy="${cy}" r="${R + 60}" gradientUnits="userSpaceOnUse">
<stop offset="${R / (R + 60)}" stop-color="#6fa8d6" stop-opacity=".45"/><stop offset="1" stop-color="#6fa8d6" stop-opacity="0"/></radialGradient>
<radialGradient id="shade" cx="${cx - R * 0.35}" cy="${cy - R * 0.45}" r="${R * 1.5}" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></radialGradient>
</defs>
<rect width="${W}" height="${H}" fill="${C.bg}"/>
<circle cx="${cx}" cy="${cy}" r="${R + 60}" fill="url(#glow)"/>
<path d="${path({ type: 'Sphere' })}" fill="${C.ocean}"/>
<path d="${path(geoGraticule10())}" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="1"/>
<path d="${land}" fill="${C.land}" stroke="${C.border}" stroke-width=".7"/>
<path d="${path({ type: 'Sphere' })}" fill="url(#shade)"/>
<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="6" fill="${C.dot}" fill-opacity=".94" stroke="${C.hi}" stroke-width="3"/>
<text x="${W / 2}" y="${py + 46}" text-anchor="middle" font-family="${font}" font-size="22" letter-spacing="4" fill="${C.brand}">WHERE IS</text>
<text x="${W / 2}" y="${py + 46 + size + 8}" text-anchor="middle" font-family="${font}" font-size="${size}" letter-spacing="1" fill="#fff">${esc(q)}</text>
<text x="34" y="54" font-family="${font}" font-size="30" letter-spacing="3" fill="${C.title}">DAILY #${day} · 1 OF 10</text>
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
    const svg = mapSvg(day, dailyNames(day)[0], shapes, 'Space Grotesk');
    const png = new Resvg(svg, { font: { fontFiles: [fontFile], loadSystemFonts: false, defaultFontFamily: 'Space Grotesk' } })
      .render().asPng();
    writeFileSync(join(OUT, `${day}.png`), png);
  }
  process.stdout.write(`social: rendered #${from}..#${from + days - 1}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
