// water/ is generated (scripts/build-water.mjs). These guard the things that
// would quietly make it useless or heavy: a build that drops the lakes or the
// capital rivers, simplification loose enough to move a river off the city
// it runs through, and files that grow past what a Chromebook should load.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';

const dir = new URL('../water/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, dir), 'utf8'));
const world = read('world.json');
const index = read('index.json');
const squareAt = (lng, lat) => read(`${Math.floor((lng + 180) / world.cell)}_${Math.floor((lat + 90) / world.cell)}.json`);

// Nearest distance in km from a point to any river segment, flat-earth
// approximation, fine at city scale.
function kmToRiver(water, lng, lat, maxRank = 99) {
  const kx = 111.32 * Math.cos(lat * Math.PI / 180), ky = 110.57;
  let best = Infinity;
  for (const f of water.rivers.features) {
    if (f.properties.r > maxRank) continue;
    for (const line of f.geometry.coordinates) {
      for (let i = 1; i < line.length; i++) {
        const ax = (line[i - 1][0] - lng) * kx, ay = (line[i - 1][1] - lat) * ky;
        const bx = (line[i][0] - lng) * kx, by = (line[i][1] - lat) * ky;
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
        best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
      }
    }
  }
  return best;
}

describe('water/', () => {
  it('has a light world stage with rivers and lakes, each tagged with a scalerank', () => {
    expect(statSync(new URL('world.json', dir)).size).toBeLessThan(250 * 1024);
    expect(world.rivers.features.length).toBeGreaterThan(150);
    expect(world.lakes.features.length).toBeGreaterThan(100);
    for (const f of [...world.rivers.features, ...world.lakes.features]) expect(typeof f.properties.r).toBe('number');
  });

  it('lists exactly the squares it ships, none of them heavy', () => {
    const files = readdirSync(dir).filter(f => /^\d+_\d+\.json$/.test(f)).map(f => f.replace('.json', ''));
    expect(files.sort()).toEqual([...index].sort());
    for (const k of index) expect(statSync(new URL(`${k}.json`, dir)).size).toBeLessThan(400 * 1024);
  });

  it('runs the big rivers through the cities they define, in both stages', () => {
    expect(kmToRiver(world, 31.236, 30.044, 2)).toBeLessThan(5);   // Cairo, Nile
    for (const [lng, lat, max] of [
      [31.236, 30.044, 2],    // Cairo, Nile
      [44.366, 33.315, 4],    // Baghdad, Tigris
      [19.04, 47.498, 2],     // Budapest, Danube
      [2.352, 48.857, 4],     // Paris, Seine
      [12.482, 41.893, 99],   // Rome, Tiber
      [100.501, 13.756, 99],  // Bangkok, Chao Phraya
    ]) expect(kmToRiver(squareAt(lng, lat), lng, lat, max)).toBeLessThan(2);
  });

  it('gives a coastal square both its land and its sea', () => {
    const malta = squareAt(14.51, 35.9);
    expect(malta.land.features.length).toBe(1);
    expect(malta.sea.features.length).toBe(1);
  });

  it('has the regional rivers in the fine stage, light enough for a Chromebook', () => {
    const fineDir = new URL('fine/', dir);
    const fineIndex = JSON.parse(readFileSync(new URL('index.json', fineDir), 'utf8'));
    for (const k of fineIndex) expect(statSync(new URL(`${k}.json`, fineDir)).size).toBeLessThan(80 * 1024);
    const fineAt = (lng, lat) => JSON.parse(readFileSync(new URL(`${Math.floor((lng + 180) / 5)}_${Math.floor((lat + 90) / 5)}.json`, fineDir), 'utf8'));
    expect(kmToRiver(fineAt(-75.70, 45.40), -75.70, 45.40)).toBeLessThan(2);   // Ottawa, the Rideau
    expect(kmToRiver(fineAt(13.40, 52.52), 13.40, 52.52)).toBeLessThan(2);     // Berlin, the Spree
  });
});
