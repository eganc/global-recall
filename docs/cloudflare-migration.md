# Moving hosting from Vercel to Cloudflare Workers

Status: code is in (`worker/`, `wrangler.jsonc`, `.assetsignore`, `migrations/`). Vercel is still
serving production until the DNS cutover below. Delete this file once step 7 is done.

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
| `api/leaderboard.js` on Upstash Redis     | `worker/leaderboard.js` on D1, same API contract     |
| per-PR preview deploys                    | `.github/workflows/preview.yml`, staging Worker + DB |

One change in behaviour: Vercel served every file in the repo, including `ios/`,
`android/`, `docs/` and `CLAUDE.md`. The Worker serves only the allow-list. If you add
a public file, add it to `.assetsignore` or it 404s.

## Why D1 and not Upstash

The Upstash database was created through Vercel's marketplace, so it lives in a
Vercel-managed Upstash account and its token can't be read from the CLI. Keeping Upstash
meant a new database in another account anyway. D1 is a binding in the same Cloudflare
account: no tokens, previews get their own database, and it's SQL for when boards grow
groups or weekly windows. Ties now rank by arrival order instead of Redis's member
string.

## Runbook (on Egan's machine, where wrangler is logged in)

1. **Databases.** `npx wrangler d1 create global-recall` and
   `npx wrangler d1 create global-recall-preview`; their ids go in `wrangler.jsonc`.
2. **Schema.** `npm run db:migrate` applies new migrations to both databases by hand. CI
   also does it on every deploy, so this is only for one-offs. Done for `0001` on
   2026-12-03.
3. **Copy the board.** `node scripts/copy-leaderboard.mjs > /tmp/board.sql` then
   `npx wrangler d1 execute global-recall --remote --file /tmp/board.sql`. It reads the
   public GET on the Vercel deployment, so no Upstash token is needed. It skips rows it
   already has, so run it again right after the DNS cutover to pick up scores posted in
   between. As of 2026-12-03 the Vercel leaderboard returns 500 on every read (the
   Upstash integration shows as uninstalled), so there was nothing to copy and the D1
   board starts empty unless that database comes back.
4. **Deploy.** `npx wrangler deploy`, then compare
   `https://global-recall.egancheung.workers.dev/api/leaderboard?mode=sprint` with
   `https://globalrecall.app/api/leaderboard?mode=sprint`.
5. **CI and previews.** Same pattern as dailies: GitHub Actions, not Cloudflare's Git
   integration. `ci.yml` tests every PR and deploys `main` (migrations, then
   `wrangler deploy`). `preview.yml` uploads each PR as a version of the separate
   `global-recall-staging` Worker, aliased `pr-<N>`, bound to `global-recall-preview`,
   and puts `https://pr-<N>-global-recall-staging.egancheung.workers.dev` in the job
   summary. Both read a `production` GitHub environment on the repo that holds the
   `CLOUDFLARE_API_TOKEN` secret (Workers Scripts edit + D1 edit) and the
   `CLOUDFLARE_ACCOUNT_ID` variable.
6. **DNS cutover (production, needs a go-ahead).** Both `globalrecall.app` and
   `themillrace.ca` are zones in the same Cloudflare account, so all three hosts can be
   Worker custom domains: `globalrecall.app`, `www.globalrecall.app` and
   `globalrecall.themillrace.ca`, as `routes` entries with `"custom_domain": true` in
   `wrangler.jsonc` or from the dashboard. Cloudflare refuses a custom domain while a
   conflicting A/CNAME record exists, so the Vercel records come out first, a minute or
   so of downtime. Then re-run step 3.
7. **Retire Vercel.** Once production has run on the Worker for a few days: disconnect
   the Vercel Git integration, delete `vercel.json`, `api/`, and the `@upstash/redis`
   dependency, remove the Upstash integration in Vercel, and drop the Vercel line from
   CLAUDE.md. Point `API_ORIGIN` in `play.html` at `https://globalrecall.app` before the
   first store submission (and bump `sw.js`).
