import { describe, it, expect, beforeEach } from 'vitest';
import { handleAuth } from './signin.js';
import { handleBoards } from './boards.js';
import { verifyIdToken, base64url } from './google.js';
import { fakeD1 } from './test-d1.js';
import { makeMember } from '../src/boards.js';
import { packIdentity } from '../src/devices.js';

// A stand-in for Google: the "code" it gets back is the sub to sign in as.
const fakeGoogle = {
  authUrl: ({ redirectUri, state }) => `https://google.test/auth?${new URLSearchParams({ redirect_uri: redirectUri, state })}`,
  subject: async ({ code }) => (code === 'bad' ? null : code),
};
let env;
const opts = { google: () => fakeGoogle, newCode: () => 'KKEZVFJA' };
const req = (method, path, body) => new Request(`https://globalrecall.app${path}`,
  method === 'GET' ? {} : { method, body: JSON.stringify(body) });
const call = async (method, path, body) => {
  const res = await handleAuth(req(method, path, body), env, opts);
  return [res.status, res.status === 302 ? res.headers.get('Location') : res.status === 204 ? null : await res.json()];
};
const bundleFor = (world, name = 'Egger') => packIdentity({ name, world, list: [] }, {}, 215, 20799);

// Starts a sign-in, then has "Google" come back for `sub`. Returns the fragment.
async function signIn(sub, bundle) {
  const [, { url }] = await call('POST', '/api/auth/google', bundle ? { bundle } : {});
  const state = new URL(url).searchParams.get('state');
  const [s, loc] = await call('GET', `/api/auth/google/callback?state=${state}&code=${sub}`);
  expect(s).toBe(302);
  return new URL(loc).hash;
}

describe('sign-in', () => {
  beforeEach(() => { env = { DB: fakeD1() }; });

  it('is off without a client, and only on globalrecall.app', async () => {
    const off = async (host, e) => (await (await handleAuth(new Request(`https://${host}/api/auth`), e)).json()).google;
    expect(await off('globalrecall.app', {})).toBe(false);
    const e = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's' };
    expect(await off('globalrecall.app', e)).toBe(true);
    expect(await off('claude-x-global-recall.egancheung.workers.dev', e)).toBe(false);
    expect(await off('globalrecall.themillrace.ca', e)).toBe(false);
  });

  it('links the device that asked, and keeps only the sub and identity', async () => {
    const world = makeMember();
    expect(await signIn('sub-1', bundleFor(world))).toBe('#signin=linked');
    const row = env.DB.sqlite.prepare('SELECT * FROM google_links').get();
    expect(row.subject).toBe('sub-1');
    expect(row.world).toBe(world);
    expect(Object.keys(row)).toEqual(['subject', 'world', 'bundle', 'linked_at']);
    expect(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM login_states').get().n).toBe(0);
  });

  it('brings the account\'s player to a new device with a code it can claim', async () => {
    const world = makeMember();
    await signIn('sub-1', bundleFor(world));
    expect(await signIn('sub-1', bundleFor(makeMember(), 'Other'))).toBe('#signin=KKEZVFJA');
    const res = await handleBoards(new Request('https://x/api/boards', { method: 'POST', body: JSON.stringify({ op: 'claim', code: 'KKEZVFJA' }) }), env);
    expect((await res.json()).bundle.world).toBe(world);
  });

  it('a linked device refreshes its identity; anyone else changes nothing', async () => {
    const world = makeMember();
    await signIn('sub-1', bundleFor(world));
    expect(await call('POST', '/api/auth/identity', { bundle: bundleFor(world, 'Milo') })).toEqual([200, { linked: true }]);
    expect(JSON.parse(env.DB.sqlite.prepare('SELECT bundle FROM google_links').get().bundle).name).toBe('Milo');
    expect(await call('POST', '/api/auth/identity', { bundle: bundleFor(makeMember()) })).toEqual([200, { linked: false }]);
  });

  it('won\'t link a player already linked to another account', async () => {
    const world = makeMember();
    await signIn('sub-1', bundleFor(world));
    expect(await signIn('sub-2', bundleFor(world))).toBe('#signin=taken');
  });

  it('unlinks, and fails or cancels cleanly', async () => {
    const world = makeMember();
    await signIn('sub-1', bundleFor(world));
    expect((await call('POST', '/api/auth/unlink', { world }))[0]).toBe(204);
    expect(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM google_links').get().n).toBe(0);
    expect(await signIn('bad', bundleFor(world))).toBe('#signin=failed');
    const [, { url }] = await call('POST', '/api/auth/google', {});
    const state = new URL(url).searchParams.get('state');
    expect(await call('GET', `/api/auth/google/callback?state=${state}&error=access_denied`)).toEqual([302, 'https://globalrecall.app/play#signin=cancelled']);
    // The state was used up by that trip.
    expect(await call('GET', `/api/auth/google/callback?state=${state}&code=sub-1`)).toEqual([302, 'https://globalrecall.app/play#signin=failed']);
  });
});

describe('ID token check', () => {
  it('takes a good token and refuses a wrong audience, nonce, expiry or signature', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
    const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
    const enc = o => base64url(new TextEncoder().encode(JSON.stringify(o)));
    const now = Date.now();
    const sign = async (claims) => {
      const head = enc({ alg: 'RS256', kid: 'k1' }), body = enc(claims);
      const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`)));
      return `${head}.${body}.${base64url(sig)}`;
    };
    const good = { iss: 'https://accounts.google.com', aud: 'cid', exp: Math.floor(now / 1000) + 300, nonce: 'n', sub: '1234' };
    const check = { clientId: 'cid', nonce: 'n', now, keys: [jwk] };
    expect(await verifyIdToken(await sign(good), check)).toBe('1234');
    expect(await verifyIdToken(await sign({ ...good, aud: 'other' }), check)).toBe(null);
    expect(await verifyIdToken(await sign({ ...good, nonce: 'x' }), check)).toBe(null);
    expect(await verifyIdToken(await sign({ ...good, exp: Math.floor(now / 1000) - 3600 }), check)).toBe(null);
    const t = await sign(good);
    expect(await verifyIdToken(t.slice(0, -4) + 'AAAA', check)).toBe(null);
  });
});
