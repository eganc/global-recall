import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PIN_MAX, haversineKm, pointInFeature, distanceToFeature, pinScore, pinBand, countryAt,
} from './pin.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const GEOJSON = JSON.parse(readFileSync(
  join(__dirname, '..', 'test-fixtures', 'ne_50m_admin_0_countries.geojson'),
  'utf8',
));
const byAdmin = name => GEOJSON.features.find(f => f.properties && f.properties.ADMIN === name);

describe('haversineKm', () => {
  it('measures London to Paris at about 344 km', () => {
    expect(haversineKm(51.5074, -0.1278, 48.8566, 2.3522)).toBeGreaterThan(335);
    expect(haversineKm(51.5074, -0.1278, 48.8566, 2.3522)).toBeLessThan(350);
  });
});

describe('pointInFeature', () => {
  it('finds Paris inside France', () => {
    expect(pointInFeature(byAdmin('France'), 2.35, 48.86)).toBe(true);
  });
  it('puts Madrid outside France', () => {
    expect(pointInFeature(byAdmin('France'), -3.70, 40.42)).toBe(false);
  });
  it('handles multipolygons (Hawaii is in the United States)', () => {
    expect(pointInFeature(byAdmin('United States of America'), -155.5, 19.6)).toBe(true);
  });
  it('respects holes: Lesotho is not South Africa', () => {
    expect(pointInFeature(byAdmin('South Africa'), 28.2, -29.6)).toBe(false);
    expect(pointInFeature(byAdmin('Lesotho'), 28.2, -29.6)).toBe(true);
  });
  it('works across the antimeridian (Chukotka is Russia)', () => {
    expect(pointInFeature(byAdmin('Russia'), -175, 66)).toBe(true);
  });
});

describe('distanceToFeature', () => {
  it('is zero inside the country', () => {
    expect(distanceToFeature(byAdmin('Mongolia'), 105, 47).km).toBe(0);
  });
  it('measures to the nearest edge, not the centroid', () => {
    // Just south of the Russia–Mongolia border at Kyakhta: Russia is close
    // even though its centroid is thousands of km away.
    const { km } = distanceToFeature(byAdmin('Russia'), 106.4, 49.9);
    expect(km).toBeLessThan(60);
  });
  it('gets a cross-ocean miss roughly right', () => {
    // Mid-Atlantic at 30°N to Morocco's polygon: about 1,550 km (Natural
    // Earth's Morocco runs south to 21°N, so the nearest edge is down there).
    const { km, nearest } = distanceToFeature(byAdmin('Morocco'), -30, 30);
    expect(km).toBeGreaterThan(1400);
    expect(km).toBeLessThan(1800);
    expect(nearest.lng).toBeGreaterThan(-17.1);
  });
  it('counts outlying islands (the Azores are Portugal)', () => {
    expect(distanceToFeature(byAdmin('Portugal'), -30, 39).km).toBeLessThan(200);
  });
  it('handles a tap on the far side of the antimeridian from Fiji', () => {
    const { km } = distanceToFeature(byAdmin('Fiji'), -179.5, -17);
    expect(km).toBeLessThan(200);
  });
});

describe('pinScore', () => {
  it('gives full marks inside or within the grace distance', () => {
    expect(pinScore(0)).toBe(PIN_MAX);
    expect(pinScore(15)).toBe(PIN_MAX);
  });
  it('decays with distance and never goes negative', () => {
    expect(pinScore(100)).toBeLessThan(PIN_MAX);
    expect(pinScore(100)).toBeGreaterThan(pinScore(1000));
    expect(pinScore(1000)).toBeGreaterThan(pinScore(5000));
    expect(pinScore(20000)).toBeGreaterThanOrEqual(0);
    expect(pinScore(Infinity)).toBe(0);
  });
  it('bands scores for the share grid', () => {
    expect(pinBand(500)).toBe('perfect');
    expect(pinBand(pinScore(300))).toBe('close');
    expect(pinBand(pinScore(1500))).toBe('near');
    expect(pinBand(pinScore(4000))).toBe('missed');
  });
});

describe('countryAt', () => {
  it('names the country under the tap, or null for open sea', () => {
    const list = ['France', 'Spain', 'Kazakhstan'].map(n => ({ name: n, feat: byAdmin(n) }));
    expect(countryAt(list, -3.7, 40.4).name).toBe('Spain');
    expect(countryAt(list, -40, 30)).toBe(null);
  });
});
