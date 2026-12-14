// Optional sign-in with Google, as a Cloudflare Worker route (/api/auth/*).
// It does one thing: brings the same player to another device, like a
// transfer code that never expires. Nothing needs it and nothing is gated
// behind it; the transfer code stays the main route (kids and school accounts
// often can't sign in, and Google refuses sign-in inside the store apps).
//
//   GET  /api/auth                      -> { google }   whether sign-in works on this host
//   POST /api/auth/google { bundle }    -> { url }      where to send the browser at Google
//   GET  /api/auth/google/callback      -> 302 to /play#signin=<outcome>
//   POST /api/auth/identity { bundle }  -> { linked }   refreshes the stored identity, if linked
//   POST /api/auth/unlink { world }     -> 204
//
// The outcome rides in the fragment, which never reaches a server or a log:
//   #signin=linked     this device's player is now linked to the account
//   #signin=<code>     a transfer code for the account's player, used at once
//   #signin=cancelled  the person turned back at Google
//   #signin=failed     anything else
//
// The player is their World token (src/devices.js). Only Google's `sub` is
// kept with it, never an email or name. Sign-in uses the Evenprime OAuth
// client shared with Cairn: GOOGLE_CLIENT_ID in wrangler.jsonc vars and the
// secret as GOOGLE_CLIENT_SECRET (wrangler secret put). Only globalrecall.app
// is a registered redirect, so previews and the native API host say no.

import { googleAuth, pkceChallenge, randomText } from './google.js';
import { cleanBundle, makeTransferCode, sha256Hex, BUNDLE_MAX, TRANSFER_MINUTES } from '../src/devices.js';
import { isMember } from '../src/boards.js';

const LOGIN_MINUTES = 10;
const CALLBACK_PATH = '/api/auth/google/callback';
export const SIGNIN_HOSTS = ['globalrecall.app'];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
function json(status, body) {
  return new Response(body == null ? null : JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}

function defaultGoogle(env, url, hosts) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !hosts.includes(url.hostname)) return null;
  return googleAuth(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
}

function backToApp(url, outcome) {
  return new Response(null, {
    status: 302,
    // The address that brought the browser here holds Google's code.
    headers: { Location: `${url.origin}/play#signin=${outcome}`, 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' },
  });
}

const bundleText = b => { const t = JSON.stringify(b); return t.length <= BUNDLE_MAX ? t : null; };

async function readBody(request) {
  try { return JSON.parse(await request.text()); } catch { return null; }
}

// opts (tests): { google: (env, url) => auth | null, now: () => ms, newCode: () => code }
export async function handleAuth(request, env, opts = {}) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const url = new URL(request.url);
  const db = env.DB;
  const now = opts.now || Date.now;
  const google = () => (opts.google ? opts.google(env, url) : defaultGoogle(env, url, SIGNIN_HOSTS));
  const path = url.pathname;
  try {
    if (path === '/api/auth' && request.method === 'GET') return json(200, { google: !!google() });
    if (!db) return json(503, { error: 'unavailable' });

    if (path === '/api/auth/google' && request.method === 'POST') {
      const auth = google();
      if (!auth) return json(503, { error: 'unavailable' });
      const body = await readBody(request);
      const bundle = body && body.bundle != null ? cleanBundle(body.bundle) : null;
      if (body && body.bundle != null && !bundle) return json(400, { error: 'invalid-bundle' });
      const state = randomText(), nonce = randomText(), verifier = randomText();
      await db.prepare('DELETE FROM login_states WHERE expires_at < ?1').bind(now()).run();
      await db.prepare('INSERT INTO login_states (state_hash, verifier, nonce, bundle, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)')
        .bind(await sha256Hex(state), verifier, nonce, bundle ? bundleText(bundle) : null, now() + LOGIN_MINUTES * 60000).run();
      const target = auth.authUrl({ redirectUri: `${url.origin}${CALLBACK_PATH}`, state, nonce, challenge: await pkceChallenge(verifier) });
      return json(200, { url: target });
    }

    if (path === CALLBACK_PATH && request.method === 'GET') {
      const auth = google();
      const state = url.searchParams.get('state');
      if (!auth || !state) return backToApp(url, 'failed');
      const login = await db.prepare('DELETE FROM login_states WHERE state_hash = ?1 AND expires_at >= ?2 RETURNING verifier, nonce, bundle')
        .bind(await sha256Hex(state), now()).first();
      if (!login) return backToApp(url, 'failed');
      const code = url.searchParams.get('code');
      if (!code) return backToApp(url, url.searchParams.get('error') === 'access_denied' ? 'cancelled' : 'failed');
      const subject = await auth.subject({ code, verifier: login.verifier, redirectUri: `${url.origin}${CALLBACK_PATH}`, nonce: login.nonce });
      if (!subject) return backToApp(url, 'failed');

      const asked = login.bundle ? cleanBundle(JSON.parse(login.bundle)) : null;
      const link = await db.prepare('SELECT world, bundle FROM google_links WHERE subject = ?1').bind(subject).first();
      if (!link) {
        // No player for this account yet: link the device that asked, unless
        // its player is already linked to another account.
        if (!asked) return backToApp(url, 'failed');
        const { meta } = await db.prepare('INSERT OR IGNORE INTO google_links (subject, world, bundle, linked_at) VALUES (?1, ?2, ?3, ?4)')
          .bind(subject, asked.world, bundleText(asked), now()).run();
        return backToApp(url, meta.changes ? 'linked' : 'taken');
      }
      if (asked && asked.world === link.world) {
        await db.prepare('UPDATE google_links SET bundle = ?2 WHERE subject = ?1').bind(subject, bundleText(asked)).run();
        return backToApp(url, 'linked');
      }
      // The account's player is someone else to this device: hand it over
      // with a one-use code that the app uses at once.
      const transfer = opts.newCode ? opts.newCode()
        : makeTransferCode(() => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32);
      await db.prepare('INSERT INTO transfer_codes (code_hash, bundle, expires_at) VALUES (?1, ?2, ?3)')
        .bind(await sha256Hex(transfer), link.bundle, now() + TRANSFER_MINUTES * 60000).run();
      return backToApp(url, transfer);
    }

    // A linked device keeps the stored identity fresh (new boards, today's
    // Daily). Only the World token's holder can, since it's the match.
    if (path === '/api/auth/identity' && request.method === 'POST') {
      const body = await readBody(request);
      const bundle = cleanBundle(body && body.bundle);
      const text = bundle && bundleText(bundle);
      if (!text) return json(400, { error: 'invalid-bundle' });
      const { meta } = await db.prepare('UPDATE google_links SET bundle = ?2 WHERE world = ?1').bind(bundle.world, text).run();
      return json(200, { linked: meta.changes > 0 });
    }

    if (path === '/api/auth/unlink' && request.method === 'POST') {
      const body = await readBody(request);
      if (!body || !isMember(body.world)) return json(400, { error: 'invalid-member' });
      await db.prepare('DELETE FROM google_links WHERE world = ?1').bind(body.world).run();
      return json(204, null);
    }
    return json(404, { error: 'not-found' });
  } catch (e) {
    console.error('auth', e);
    return json(500, { error: 'server-error' });
  }
}
