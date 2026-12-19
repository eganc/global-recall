// The daily Bluesky post. Two entry points:
//
//   postDaily(env, now)  called by the cron in wrangler.jsonc (13:00 UTC).
//                        Signs in with an app password, checks the account's
//                        latest posts so a retry never doubles up, uploads the
//                        day's map (social/<day>.png, rendered at build time
//                        by scripts/render-social-maps.mjs) and posts. With no
//                        map for the day it posts the link card instead. Does nothing until both
//                        secrets are set, so previews and local dev never post.
//   handleSocial(req)    GET /api/social: the text of the next post, as plain
//                        text, so it can be read before it goes out. Posts
//                        nothing. ?day=N shows the post for Daily #N.
//
// Plus /.well-known/atproto-did, which proves to Bluesky that the account
// owns globalrecall.app, so the handle can be @globalrecall.app with no DNS
// record.
//
// Secrets (npx wrangler secret put NAME), never in the repo:
//   BSKY_DID           the account's DID (did:plc:...). Also the login name.
//   BSKY_APP_PASSWORD  an app password from Bluesky's Settings > App passwords.
//
// The text itself lives in src/social.js.

import { dailyPostFor, dailyPostText, dailyNames, nextPostTime, postedDayOf, linkFacets, mapAltText } from '../src/social.js';

const PDS = 'https://bsky.social/xrpc';
const SITE = 'https://globalrecall.app/';
const CARD = '/icons/social-card.jpg';
const MAP_W = 1200, MAP_H = 675; // scripts/render-social-maps.mjs

export function handleAtprotoDid(env) {
  const did = String(env.BSKY_DID || '').trim();
  if (!did.startsWith('did:')) return new Response('Not found', { status: 404 });
  return new Response(did, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

export async function handleSocial(request, env = {}, now = Date.now()) {
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
  const asked = Number(new URL(request.url).searchParams.get('day'));
  const at = nextPostTime(now);
  const post = asked >= 2 ? { day: asked, text: dailyPostText(asked, dailyNames(asked - 1)) } : dailyPostFor(at);
  const when = asked >= 2 ? '' : `Goes out ${new Date(at).toISOString().replace('.000Z', 'Z')}\n`;
  const map = env.ASSETS && (await asset(env, `/social/${post.day}.png`))
    ? `With the map of Daily #${post.day - 1}'s ten\n\n` : 'No map rendered for this day: posts with the link card\n\n';
  return new Response(`${when}${map}${post.text}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function xrpc(fetchImpl, method, name, { token, query, body, type } = {}) {
  const url = new URL(`${PDS}/${name}`);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v);
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = type || 'application/json';
  const res = await fetchImpl(url.toString(), {
    method,
    headers,
    body: body === undefined ? undefined : (type ? body : JSON.stringify(body)),
  });
  if (!res.ok) throw new Error(`${name} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

export async function postDaily(env, now = Date.now(), fetchImpl = fetch) {
  if (!env.BSKY_DID || !env.BSKY_APP_PASSWORD) return { skipped: 'not configured' };
  const { day, names, text } = dailyPostFor(now);

  const session = await xrpc(fetchImpl, 'POST', 'com.atproto.server.createSession', {
    body: { identifier: env.BSKY_DID, password: env.BSKY_APP_PASSWORD },
  });
  const token = session.accessJwt;
  const did = session.did;

  const feed = await xrpc(fetchImpl, 'GET', 'app.bsky.feed.getAuthorFeed', {
    token, query: { actor: did, limit: '10', filter: 'posts_no_replies' },
  });
  if ((feed.feed || []).some(f => f.post?.author?.did === did && postedDayOf(f.post?.record?.text) === day)) {
    return { skipped: 'already posted', day };
  }

  const embed = (await mapEmbed(env, fetchImpl, token, day, names)) || (await cardEmbed(env, fetchImpl, token));
  const created = await xrpc(fetchImpl, 'POST', 'com.atproto.repo.createRecord', {
    token,
    body: {
      repo: did,
      collection: 'app.bsky.feed.post',
      record: {
        $type: 'app.bsky.feed.post',
        text,
        facets: linkFacets(text),
        langs: ['en'],
        createdAt: new Date(now).toISOString(),
        embed,
      },
    },
  });
  return { posted: created.uri, day };
}

async function asset(env, path) {
  try {
    const res = await env.ASSETS.fetch(new Request(new URL(path, SITE)));
    return res.ok ? await res.arrayBuffer() : null;
  } catch (e) {
    console.error('social: asset fetch failed', path, e);
    return null;
  }
}

async function upload(fetchImpl, token, bytes, type) {
  return (await xrpc(fetchImpl, 'POST', 'com.atproto.repo.uploadBlob', { token, body: bytes, type })).blob;
}

// The day's map of yesterday's ten, or null if this deploy didn't render one.
async function mapEmbed(env, fetchImpl, token, day, names) {
  const png = await asset(env, `/social/${day}.png`);
  if (!png) return null;
  try {
    return {
      $type: 'app.bsky.embed.images',
      images: [{
        image: await upload(fetchImpl, token, png, 'image/png'),
        alt: mapAltText(day - 1, names),
        aspectRatio: { width: MAP_W, height: MAP_H },
      }],
    };
  } catch (e) {
    console.error('social: map upload failed', e);
    return null;
  }
}

// The fallback: a link card. Bluesky doesn't build cards itself, the poster
// uploads the picture; if even that fails, the card goes without one.
async function cardEmbed(env, fetchImpl, token) {
  const external = {
    uri: SITE,
    title: 'Global Recall · Where is everything?',
    description: 'Ten countries a day. Drop a pin on each and see how close you got. Free, no sign-up.',
  };
  const jpg = await asset(env, CARD);
  if (jpg) {
    try {
      external.thumb = await upload(fetchImpl, token, jpg, 'image/jpeg');
    } catch (e) {
      console.error('social: card upload failed', e);
    }
  }
  return { $type: 'app.bsky.embed.external', external };
}
