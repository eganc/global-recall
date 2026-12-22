const CACHE = 'global-recall-v111';

// CACHE CHECKLIST: when adding new JS module files, add their paths here AND
// bump the CACHE version string above. Silent stale-cache failures on deploy
// are the #1 debugging trap in this project. Night/dark textures are lazy-cached
// on first style switch — do NOT add them back here (saves ~4MB on first install).
const PRECACHE = [
  '/',            // the game, as globalrecall.app
  '/play',        // the game, as the manifest's start_url and share links request it
  '/play.html',   // the game, by filename
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/favicon-32.png',
  '/icons/apple-touch-icon.png',
  'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;700;900&family=Inter:wght@400;600;700&display=swap',
  // The major rivers and lakes (~50 KB), so they're there offline. The
  // 10-degree detail squares are cached as they're viewed, not up front.
  '/water/world.json',
  '/water/index.json',
  '/water/fine/index.json',
];

// The game can't start without these. If any fails to download, the install
// fails, the version already on the device keeps working, and the browser tries
// again on the next visit.
const CORE = [
  '/index.html',  // the game: native shells copy play.html here (cap:copy), the Worker rewrites it on the web
  '/vendor/maplibre-gl-5.6.0.js',
  '/vendor/maplibre-gl-5.6.0.css',
  '/vendor/countries-50m-5.1.2.json',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(CORE).then(() =>
      Promise.allSettled(PRECACHE.map(url =>
        cache.add(url).catch(() => console.warn('[SW] Failed to cache:', url))
      ))
    )).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  // Only same-origin GETs go through the cache. Analytics beacons and other
  // POSTs pass straight to the network, and a failed one must never be
  // answered with the offline game page.
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).hostname === 'static.cloudflareinsights.com') return;
  // /api/* is the leaderboard — always live, never cached. Otherwise a
  // GET /api/leaderboard?mode=sprint result would freeze on whatever
  // snapshot landed first.
  const url = new URL(e.request.url);
  if (url.pathname.startsWith('/api/')) {
    e.respondWith(fetch(e.request).catch(() => new Response('{"error":"offline"}', { status: 503 })));
    return;
  }
  e.respondWith(
    caches.match(e.request).then(cached => {
      if (cached) return cached;
      return fetch(e.request).then(res => {
        if (!res || res.status !== 200 || res.type === 'opaque') return res;
        const clone = res.clone();
        caches.open(CACHE).then(cache => cache.put(e.request, clone));
        return res;
      }).catch(err => {
        // Offline navigation falls back to the game. Anything else has to fail
        // as itself: a script answered with a web page can't be retried.
        if (e.request.mode !== 'navigate') throw err;
        return caches.match('/index.html');
      });
    })
  );
});
