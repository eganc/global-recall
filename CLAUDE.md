# Global Recall

A geography game that uses a 3D globe as a memory palace, aimed at adults who'd like to
actually know where every country is. Live at `globalrecall.app`. Side project published
by Millrace Inc.

This file holds the things that cause real bugs or break returning players if you don't
know them, plus how the owner likes to work. It deliberately doesn't hold status, scope or
roadmap. For those:

- What's in flight and what's next: `TODOS.md`
- Bugs and feedback, triaged as FT-NNN: `docs/feedback-log.md`
- Product thesis and the "why": `docs/product-brief.md`
- Why the stack is what it is: `docs/stack-decision.md`, `docs/maplibre-migration-plan.md`
- What shipped and when: `git log`

The stack choices below describe how the project is today, not rules. If something would
be better done differently (a build step, splitting `play.html`, a different library),
say so with the concrete reason and ask before doing it.

## How it's built

- `play.html` is the game: one file, vanilla JS, no build step. `about.html` is the static
  About page (story, modes, privacy link) and shares no code with it.
- Map: MapLibre GL JS 5.6.0, `projection: 'globe'` with a flat Mercator toggle
  (Render Mode, stored in `gr_lite_mode`). Country shapes are Natural Earth
  `admin_0_countries`. Both are served from `/vendor/`, which `scripts/vendor.mjs` builds at
  deploy time (run it once for local dev), with the public CDNs as the fallback. Loading
  retries by itself (`src/load.js`, mirrored in `play.html`).
- Persistence: `localStorage` under a `gr_` prefix, always through the `Storage` module
  (`src/storage.js`, mirrored inline in `play.html`). The key list and schema live there.
- Boards: the Daily ranks on friend boards and the World board (`/api/boards`,
  `worker/boards.js`, on Cloudflare D1; schema in `migrations/`). The old Sprint/Strict
  high-score screen was cut in Dec 2026; `/api/leaderboard` (`worker/leaderboard.js`)
  stays up because installed native builds still post to it, and `gr_leaderboard`,
  `gr_my_scores` and `gr_ghost` stay in the storage schema untouched.
- Hosting: a Cloudflare Worker (`wrangler.jsonc`, `worker/`), deployed from `main` by
  Workers Builds, with a preview per PR on its own D1 database. Builds don't migrate
  D1: run `npm run db:migrate` before merging a PR that adds a migration. The hostnames
  are custom domains in `wrangler.jsonc`. `globalrecall.app` is canonical.
  `globalrecall.themillrace.ca` is what the native shells call for `/api/leaderboard`,
  so don't retire it. `docs/cloudflare-migration.md` is the record of the move off Vercel.
- Served files are an allow-list in `.assetsignore`. A new public file 404s until it's
  added there.
- Routing: `/`, `/play` and `/index.html` all serve `play.html` (there's no splash; the
  game's home screen is the pitch), and `/about` serves `about.html`. It's all in
  `worker/index.js` along with the cache headers and the www redirect.
- Native: Capacitor, bundle `com.millrace.globalrecall`, in `ios/` and `android/`.
  `npm run cap:copy` (`scripts/cap-copy.mjs`) builds the gitignored `www/`: it lands
  `play.html` at `www/index.html` and vendors MapLibre and the shapes so the store apps
  start offline. Run `npm run cap:sync` after changing `play.html`, `sw.js` or
  `manifest.json`.
- Tests: Vitest, `npm test`. Testable helpers live in `src/*.js`.

## Things that will bite you

- **The `src/` mirrors.** Each tested module in `src/` has an inline copy in `play.html`
  (search "Mirror of src/"). Edit one, edit the other. Tests only cover the `src/` copy.
- **Service worker cache.** Bump `CACHE` in `sw.js` (`global-recall-vN`) on every shipped
  change or players keep the old code.
- **Schema migrations.** The runner walks every version on boot. Never rewrite an existing
  migration; add a new one.
- **Daily seeding.** The daily set depends on country order and the launch constant
  `Date.UTC(2026, 4, 12)` in `getDailyNumber`. Changing either breaks existing streaks.
  The Daily follows the player's local date (`getLocalDailyNumber`; the inline
  `getDailyNumber` in `play.html` is that), so at any moment players span the server's
  UTC Daily ±1. The server takes UTC−2..UTC+1 (`dayInWindow` in `src/boards.js`).
- **Country count.** 200, decided by the Natural Earth rule in `docs/country-list.md`.
  `TOTAL` and `MAX_SCORE` in `worker/leaderboard.js` track it; a hardcoded `195` in the UI
  is a stale label.
- **Matching.** Alias lists in `RAW` in `play.html` are tuned for typo tolerance and
  covered by `src/core.test.js`. Adding aliases is safe; changing the matcher needs care.
- **The Daily is Pin Drop.** It runs as mode `pin` with `pinDaily` on, over the same
  `getDailyCountries()` ten the old identify Daily used, and posts to the boards as kind
  `pin100`: 100 a pin, 50 for the right country plus up to 50 for closeness to the
  capital (`pinScore` in `src/pin.js`). Before it's played, the home page *is* its first question (`homeLive`).
- **Footsteps links are forever.** The Daily share puts the sharer's pins in the link
  (`?fs=1.<day>.<name>.<pins>`, `src/footsteps.js`, mirrored in `play.html`). Old links sit
  in group chats indefinitely, so never change how version 1 decodes; add a version.
- **The Bluesky post names today's first country.** The Worker cron (`worker/social.js`,
  text in `src/social.js`) posts at 13:00 UTC. It names nothing of today's ten past the
  first, which the home page already shows everyone. Its middle line is stats from
  yesterday's World board (`board_scores` pins), tiered by player count; those are only
  ever aggregates, as migration 0008 promises. It needs `src/countries.js` to match
  `RAW` (a test checks). Its card pictures are rendered at build time into `social/`
  (wrangler's build step), and the Worker 404s `/social/` because tomorrow's picture names
  tomorrow's first country.
- **Sprint runs on the identify engine.** The `strict*` functions and `#strict-panel`
  are named after the Strict mode that was cut in Dec 2026; Sprint is their only user
  now. Old `?ghost=` share links still arrive and are ignored.
- **Two languages.** UI copy lives in `STRINGS` in `src/i18n.js` (mirrored in `play.html`,
  and a test fails if the copy drifts). New text goes through `T('key')` with both `en` and
  `fr` filled in. Show country and capital names with `cn(c)` / `capOf(c)`, but store, post,
  seed and link with `c.canonical`, which stays English. `about.html` has its own `FR` table.
- **Bundle ID and publisher** are fixed at first store submission.

## Ask before doing

These either hit returning players, cost money or privacy, or can't be undone:

- Storage schema changes.
- Changes to the country list, the daily seeding, or the shape of the Daily.
- A new third-party script, analytics or telemetry in `play.html` or `about.html`.
- Anything touching the bundle ID, app name or store listings.
- Pushing to `main`, which deploys to production.
- Closing an FT ticket, especially one marked pending device verification.

## Working conventions

- Voice: write like a builder talking to another builder, in code comments, commits and
  replies. No hype, no restating the question, no hedging everything, prose over bullet
  lists when prose is clearer.
- Commits: a tight headline, then a paragraph on why. No emoji in commit text. Add the
  `Co-Authored-By` trailer on AI-assisted commits.
- UI copy emojis (🔥 ⊕ ◎ 📅 🌃 ⚡ and friends) are part of the visual language. Keep them;
  add new ones only on purpose.
- No stray `console.log` in shipped code. `console.error` on real error paths is fine.
- Run `npm test` before shipping.
