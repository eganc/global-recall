// Sign-in with Google: OpenID Connect, the authorization-code flow with PKCE.
// Ported from Cairn (eganc/dailies worker/google.ts) and shares its OAuth
// client, Evenprime, so a person has the same Google ID in both games. Only
// the person's opaque ID (`sub`) leaves this file; the ID token, and anything
// else Google sends, is checked and dropped.

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const LEEWAY_MS = 60_000;   // clocks drift: an ID token is taken this long past its expiry

export function base64url(bytes) {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text) {
  const plain = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(plain.length);
  for (let i = 0; i < plain.length; i++) bytes[i] = plain.charCodeAt(i);
  return bytes;
}

// 32 random bytes, as base64url: a state, a nonce or a PKCE verifier.
export function randomText() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function pkceChallenge(verifier) {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

const isRecord = v => typeof v === 'object' && v !== null && !Array.isArray(v);

function readPart(part) {
  if (!part) return null;
  try {
    const v = JSON.parse(new TextDecoder().decode(fromBase64url(part)));
    return isRecord(v) ? v : null;
  } catch { return null; }
}

// The `sub` of a Google ID token once its signature, issuer, audience, expiry
// and nonce all check out; null otherwise. check: { clientId, nonce, now, keys }.
export async function verifyIdToken(token, check) {
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = readPart(headerPart);
  const claims = readPart(payloadPart);
  if (!header || !claims || header.alg !== 'RS256') return null;
  const jwk = check.keys.find(k => k && k.kid === header.kid && k.kty === 'RSA');
  if (!jwk) return null;
  let valid = false;
  try {
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromBase64url(signaturePart),
      new TextEncoder().encode(`${headerPart}.${payloadPart}`));
  } catch { return null; }
  if (!valid) return null;
  const { iss, aud, exp, nonce, sub } = claims;
  if (typeof iss !== 'string' || !ISSUERS.has(iss)) return null;
  if (aud !== check.clientId) return null;
  if (typeof exp !== 'number' || exp * 1000 + LEEWAY_MS <= check.now) return null;
  if (nonce !== check.nonce) return null;
  if (typeof sub !== 'string' || !sub.length || sub.length > 255) return null;
  return sub;
}

// Google, for real. Tests pass a stand-in with the same two methods.
export function googleAuth(clientId, clientSecret, fetchFn = fetch, now = Date.now) {
  return {
    authUrl({ redirectUri, state, nonce, challenge }) {
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid',            // the person's ID and nothing else: no email, name or picture
        state, nonce,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        prompt: 'select_account',
      });
      return `${AUTH_URL}?${params}`;
    },
    async subject({ code, verifier, redirectUri, nonce }) {
      const tokenRes = await fetchFn(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code, client_id: clientId, client_secret: clientSecret,
          redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: verifier,
        }).toString(),
      });
      if (!tokenRes.ok) return null;
      const body = await tokenRes.json().catch(() => null);
      if (!isRecord(body) || typeof body.id_token !== 'string') return null;
      const keysRes = await fetchFn(KEYS_URL);
      if (!keysRes.ok) return null;
      const jwks = await keysRes.json().catch(() => null);
      if (!isRecord(jwks) || !Array.isArray(jwks.keys)) return null;
      return verifyIdToken(body.id_token, { clientId, nonce, now: now(), keys: jwks.keys });
    },
  };
}
