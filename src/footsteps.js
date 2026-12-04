// Footsteps: the spoiler-free Daily share. Mirrored inline in play.html
// ("Mirror of src/footsteps.js"). When you edit one, edit both.
//
// The sharer's ten pins travel in the link itself (?fs=...), so the server
// stores nothing new. The friend's device recomputes every distance from the
// pins and the day's countries, which it already knows. The payload is
// binary in base64url, so the link doesn't spell out where anyone went.
//
//   1.<day>.<name>.<pins>
//   name: UTF-8 in base64url, may be empty
//   pins: int16 little-endian pairs of lng*100, lat*100 (about 1 km)

import { DAILY_LAUNCH, getDailySeed } from './core.js';

export const FS_VERSION = '1';
export const FS_NAME_MAX = 14;
const MAX_PINS = 10;

function b64urlFromBytes(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesFromB64url(str) {
  if (!/^[A-Za-z0-9_-]*$/.test(str)) throw new Error('bad base64url');
  const pad = str.length % 4 ? '='.repeat(4 - (str.length % 4)) : '';
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Board names can be anything; keep the printable part and cap the length.
export function cleanName(name) {
  return Array.from(String(name || '').replace(/[\u0000-\u001f\u007f]/g, '').trim())
    .slice(0, FS_NAME_MAX).join('').trim();
}

export function encodeFootsteps({ day, name, pins }) {
  const list = (pins || []).slice(0, MAX_PINS);
  const buf = new Uint8Array(list.length * 4);
  const dv = new DataView(buf.buffer);
  list.forEach((p, i) => {
    dv.setInt16(i * 4, Math.round(Math.max(-180, Math.min(180, p.lng)) * 100), true);
    dv.setInt16(i * 4 + 2, Math.round(Math.max(-90, Math.min(90, p.lat)) * 100), true);
  });
  const nameBytes = new TextEncoder().encode(cleanName(name));
  return [FS_VERSION, String(day | 0), b64urlFromBytes(nameBytes), b64urlFromBytes(buf)].join('.');
}

// Returns { day, name, pins } or null for anything malformed.
export function decodeFootsteps(raw) {
  try {
    const parts = String(raw || '').split('.');
    if (parts.length !== 4 || parts[0] !== FS_VERSION) return null;
    if (!/^\d{1,6}$/.test(parts[1])) return null;
    const day = Number(parts[1]);
    if (day < 1) return null;
    const name = cleanName(new TextDecoder().decode(bytesFromB64url(parts[2])));
    const buf = bytesFromB64url(parts[3]);
    if (!buf.length || buf.length % 4 || buf.length / 4 > MAX_PINS) return null;
    const dv = new DataView(buf.buffer);
    const pins = [];
    for (let i = 0; i < buf.length; i += 4) {
      const lng = dv.getInt16(i, true) / 100, lat = dv.getInt16(i + 2, true) / 100;
      if (Math.abs(lng) > 180 || Math.abs(lat) > 90) return null;
      pins.push({ lng, lat });
    }
    return { day, name, pins };
  } catch {
    return null;
  }
}

// The UTC date that Daily #num was played on, for re-deriving a past day's
// ten. Inverse of getDailyNumber; the seed math itself is untouched.
export function dailyDateFor(num) {
  return new Date(DAILY_LAUNCH + (Math.max(1, num | 0) - 1) * 86400000);
}

export function dailySeedFor(num) {
  return getDailySeed(dailyDateFor(num));
}

// The pin the postcard front celebrates: highest score, then the shortest
// distance (d, else km), then the earliest round.
export function bestPinIndex(outcomes) {
  const dist = o => (o.d != null ? o.d : o.km);
  let best = -1;
  (outcomes || []).forEach((o, i) => {
    if (!o) return;
    const b = outcomes[best];
    if (best < 0 || o.score > b.score || (o.score === b.score && dist(o) < dist(b))) best = i;
  });
  return best;
}

// "bullseye" for a hit, otherwise whole kilometres with separators.
export function kmCaption(km) {
  if (!(km > 0)) return 'bullseye';
  return `${Math.max(1, Math.round(km)).toLocaleString('en-US')} km`;
}
