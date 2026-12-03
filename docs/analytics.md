# Analytics

How to answer "how is the game doing?" There's no dashboard to build. Ask Claude, which
queries Cloudflare directly through the **Cloudflare API MCP server** connector
(`https://mcp.cloudflare.com/mcp`, added on claude.ai under Settings, Connectors).

Two sources, both on the Cloudflare account `68f249fa8e190c9a8f910ff31572e016`:

| What | Where | How to query |
| --- | --- | --- |
| Visits, referrers, pages, countries, devices | Cloudflare Web Analytics, site `globalrecall.app` (site tag `6e50547a6536407d844a4e655eb73a1e`) | GraphQL: `POST /graphql`, dataset `rumPageloadEventsAdaptiveGroups` |
| Daily ratings, leaderboard, friend boards (and game events, once they exist) | D1 `global-recall` (`cb1f6660-ae6c-4a4c-a256-ce6379267a67`) | `POST /accounts/{account}/d1/database/{id}/query` with `{ "sql": "..." }` |

Web Analytics is cookieless: it counts page loads and visits, not people. It runs on the
web only. `scripts/cap-copy.mjs` strips the beacon from the store builds, so the app privacy
labels stay "no data collected". The preview D1 (`global-recall-preview`) holds test taps from
PR previews; leave it out of real numbers.

## Web Analytics queries

Run these with the connector's `execute` tool as
`cloudflare.request({ method: 'POST', path: '/graphql', body: { query, variables } })`.
Every query filters on `siteTag` so other sites on the account stay out.

Page loads and visits per day:

```graphql
query ($a: String!, $site: String!, $since: Date!) {
  viewer { accounts(filter: { accountTag: $a }) {
    rumPageloadEventsAdaptiveGroups(limit: 100, orderBy: [date_ASC],
      filter: { siteTag: $site, date_geq: $since }) {
      count
      sum { visits }
      dimensions { date }
    }
  } }
}
```

Swap `dimensions { date }` for any of these to slice it differently:

- `refererHost`: where visits come from. A share shows up as `?ref=` on the path.
- `requestPath`: splash (`/`) vs game (`/play`).
- `countryName`
- `deviceType`

Change `orderBy` to `[count_DESC]` for a top-N list.

## D1 queries

Daily ratings (👎 = 1, 😐 = 2, 👍 = 3), the last two weeks:

```sql
SELECT day, SUM(rating = 1) AS down, SUM(rating = 2) AS meh, SUM(rating = 3) AS up,
       COUNT(*) AS n, ROUND(AVG(score * 1.0 / total), 2) AS avg_score
FROM ratings GROUP BY day ORDER BY day DESC LIMIT 14;
```

`day` is the Daily number (`getDailyNumber`, where 1 = 2026-05-12 UTC). The same summary is public
at `GET https://globalrecall.app/api/feedback`.

Leaderboard and friend boards:

```sql
SELECT mode, COUNT(*) AS n, MAX(score) AS best FROM scores GROUP BY mode;
SELECT day, COUNT(*) AS plays, COUNT(DISTINCT member) AS players FROM board_scores
  WHERE board = 'world' GROUP BY day ORDER BY day DESC LIMIT 14;
```

D1 migrations aren't applied by deploys. If a table is missing, run `npm run db:migrate`.
