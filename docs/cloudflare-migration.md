# Moving hosting from Vercel to Cloudflare Workers

Status: code is in (`worker/`, `wrangler.jsonc`, `.assetsignore`). Vercel is still
serving production until the DNS cutover below. Delete this file once step 6 is done.

## Why

Consistency with the other Millrace projects, which already run on Workers. Also,
Vercel Hobby's terms don't allow commercial use, which would bite the day this makes
money. Nothing the game does depends on Vercel specifically.

## What moved where

| vercel.json / Vercel                      | Cloudflare                                           |
|-------------------------------------------|------------------------------------------------------|
| static files from the repo root           | Workers static assets, allow-list in `.assetsignore` |
| `/play` rewrite to `/play.html`           | `REWRITES` in `worker/index.js`                      |
| `www.globalrecall.app` 308 to apex        | top of `worker/index.js`                             |
| no-cache headers on HTML, `sw.js`, etc.   | `cacheControlFor()` in `worker/index.js`             |
| `api/leaderboard.js` (Vercel function)    | `worker/leaderboard.js`, same contract, same Upstash |
| per-PR preview deploys                    | Workers Builds + Worker Previews (`"previews": {}`)  |

One change in behaviour: Vercel served every file in the repo, including `ios/`,
`android/`, `docs/` and `CLAUDE.md`. The Worker serves only the allow-list. If you add
a public file, add it to `.assetsignore` or it 404s.

## Runbook (on Egan's machine, where wrangler is logged in)

1. **Get the Upstash credentials.** `npx vercel env pull .env.vercel` gives
   `KV_REST_API_URL` and `KV_REST_API_TOKEN` (the Worker accepts those names or the
   `UPSTASH_REDIS_REST_*` ones). Check in the Upstash console who owns the database. If it
   was created through the Vercel marketplace integration and lives under a
   Vercel-managed account, removing the integration can delete it, so don't touch the
   Vercel project until the board is on a database you own (the board is two sorted sets
   of at most 100 rows each; copying them is a few `ZRANGE`/`ZADD` calls).
2. **Secrets.**
   `npx wrangler secret put UPSTASH_REDIS_REST_URL` and `... UPSTASH_REDIS_REST_TOKEN`.
   Previews don't inherit production secrets, so also
   `npx wrangler preview base-config secret put` for both. Previews then write to the
   same board as production, which is how Vercel previews behaved too.
3. **First deploy.** `npx wrangler deploy`, then check
   `https://global-recall.<subdomain>.workers.dev/`, `/play`, and
   `/api/leaderboard?mode=sprint`.
4. **Git integration.** Cloudflare dashboard, Workers, `global-recall`, Settings, Build:
   connect `eganc/global-recall`, production branch `main`, deploy command
   `npx wrangler deploy`, and tick "Enable Preview Builds" so each PR gets a preview URL
   in a comment.
5. **DNS cutover (production, needs a go-ahead).** Add custom domains for
   `globalrecall.app`, `www.globalrecall.app` and `globalrecall.themillrace.ca`, as
   `routes` entries with `"custom_domain": true` in `wrangler.jsonc` or from the
   dashboard. Cloudflare refuses a custom domain while a conflicting A/CNAME record
   exists, so the Vercel records come out first, a minute or so of downtime.
   `globalrecall.themillrace.ca` only works this way if the `themillrace.ca` zone is in
   the same Cloudflare account; if it isn't, that host keeps pointing at Vercel until it
   is. It matters because the native shells call it for `/api/leaderboard`.
6. **Retire Vercel.** Once production has run on the Worker for a few days: disconnect
   the Vercel Git integration, delete `vercel.json`, `api/`, and the `@upstash/redis`
   dependency, and update the hosting lines in `CLAUDE.md`. Point `API_ORIGIN` in
   `play.html` at `https://globalrecall.app` before the first store submission (and bump
   `sw.js`).
