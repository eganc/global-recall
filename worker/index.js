// The Cloudflare Worker that serves globalrecall.app.
//
// Everything that used to live in vercel.json is here, in one place:
//   - www.globalrecall.app redirects to the apex
//   - /api/leaderboard is the leaderboard (worker/leaderboard.js)
//   - /api/boards is the daily friend boards (worker/boards.js)
//   - /api/feedback is the one-tap Daily rating (worker/feedback.js)
//   - /api/event is the web beta's event log (worker/events.js)
//   - /api/remind is the calendar reminder's .ics (worker/reminder.js)
//   - /api/auth/* is the optional Google sign-in (worker/signin.js)
//   - /api/social shows the next daily Bluesky post, and
//     /.well-known/atproto-did proves the account owns this domain
//     (worker/social.js). The cron below posts it.
//   - /, /play and /index.html all serve play.html (the game). /index.html
//     is where the native shells keep it, so the service worker's precache
//     list works the same on the web. /about serves about.html, the page
//     with the story, the modes and the privacy link.
//   - the HTML and the service worker go out with no-cache headers, so a
//     deploy reaches people on their next load
//
// The Worker runs first on every request (run_worker_first in
// wrangler.jsonc) and hands static files to the assets binding. That keeps
// the routing explicit instead of leaning on Cloudflare's html_handling,
// which would redirect /play.html to /play and trip up the service worker's
// precache list. What gets uploaded as an asset is the allow-list in
// .assetsignore.

import { handleLeaderboard } from './leaderboard.js';
import { handleBoards } from './boards.js';
import { handleFeedback } from './feedback.js';
import { handleAuth } from './signin.js';
import { handleEvent } from './events.js';
import { handleRemind } from './reminder.js';
import { handleSocial, handleAtprotoDid, postDaily } from './social.js';

const NO_STORE = 'no-cache, no-store, must-revalidate';

// Same Cache-Control rules vercel.json had.
export function cacheControlFor(pathname) {
  if (['/', '/index.html', '/play', '/play.html', '/about', '/about.html', '/sw.js'].includes(pathname)) return NO_STORE;
  if (pathname === '/manifest.json') return 'no-cache';
  if (pathname.startsWith('/icons/')) return 'public, max-age=86400';
  // Versioned file names (scripts/vendor.mjs), so a copy never goes stale.
  if (pathname.startsWith('/vendor/')) return 'public, max-age=31536000, immutable';
  return null;
}

const REWRITES = {
  '/': '/play.html',
  '/index.html': '/play.html',
  '/play': '/play.html',
  '/about': '/about.html',
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.hostname === 'www.globalrecall.app') {
      url.hostname = 'globalrecall.app';
      return Response.redirect(url.toString(), 308);
    }

    if (url.pathname === '/api/leaderboard') return handleLeaderboard(request, env);
    if (url.pathname === '/api/boards') return handleBoards(request, env);
    if (url.pathname === '/api/feedback') return handleFeedback(request, env);
    if (url.pathname === '/api/event') return handleEvent(request, env);
    if (url.pathname === '/api/remind') return handleRemind(request);
    if (url.pathname === '/api/social') return handleSocial(request, env);
    if (url.pathname === '/.well-known/atproto-did') return handleAtprotoDid(env);
    // The post's maps: tomorrow's shows today's ten, so only the cron (through
    // the assets binding) reads them.
    if (url.pathname.startsWith('/social/')) return new Response('Not found', { status: 404 });
    if (url.pathname === '/api/auth' || url.pathname.startsWith('/api/auth/')) return handleAuth(request, env);

    const assetUrl = new URL(url);
    if (REWRITES[url.pathname]) assetUrl.pathname = REWRITES[url.pathname];
    const res = await env.ASSETS.fetch(new Request(assetUrl, request));

    const cc = cacheControlFor(url.pathname);
    if (!cc || !res.ok) return res;
    const out = new Response(res.body, res);
    out.headers.set('Cache-Control', cc);
    return out;
  },

  // The daily Bluesky post, on the cron in wrangler.jsonc.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(postDaily(env, event.scheduledTime).catch(e => console.error('social: post failed', e)));
  },
};
