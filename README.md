# Global Recall

Type country names. Watch them light up on a spinning globe. That's it.

**[globalrecall.app](https://globalrecall.app)**

---

## Why I built this

When I was a kid I used to take the blank maps of Canada that my teachers handed out, bring home a stack of photocopies, and spend hours filling in every city and town and lake I could think of. I just loved maps.

In Cégep I took a world geography course. The entire grade was one exam — name every country on a map. That's it. At the time it felt hard. But years later it still pays off in small ways all the time. You meet someone, you know where they're from. You hear something in the news, you can actually picture it. It's one of those things that sounds like useless trivia until it isn't.

My son started learning world geography a couple years ago. I looked at the apps out there and honestly, I thought I could do better. So here we are.

---

## How it works

Ten countries a day, the same ten for everyone. Drop a pin where you think each one is.

**The Daily** is Pin Drop: each pin is worth 100, 50 for landing in the right country and up
to 50 for closeness to its capital (minus 1 per 20 km). A pin in the wrong country can still
get up to 25 for being near the border. A perfect day is 1,000. Your first run counts on the
world board and on any friend boards you've joined, and sharing it sends a link of
undeveloped snapshots that develop into a postcard once your friend has played.

**Practice:**
- **Easy Mode** — multiple choice with continent hints, for when naming from memory is too hard (which is most of us, honestly)
- **Pin Drop** — ten random countries at a time, scored like the Daily
- **Sprint** — a country lights up, you name it. One minute, how many can you get?
- **Strict** — all 200, named on sight. Two hints when you're truly stuck (the capital, then the first letter), and skipping is the only way to miss

**The Big One** (Name All) — no timer, no highlights, no prompts, just try to get all 200
from memory. It's the trophy.

**Why 200 and not 195?** The UN's 195, plus Taiwan, Kosovo, Western Sahara, Somaliland and
Northern Cyprus. The rule is that we don't adjudicate sovereignty — if Natural Earth draws
a place as its own feature with itself as sovereign, you're asked to name it. Contested
places are the ones people can never place, which is exactly why they're in.
[Full reasoning](docs/country-list.md).

**A few things that make it nicer to use:**
- In the typing modes, spelling is forgiven within reason ("Liechtenstien" works, "Madagasgar" works). Drop a
  letter entirely and it won't — the matcher tolerates wrong letters, not missing ones
- Common alternate names work too — Burma, Holland, Swaziland, Czechia, England
- The globe flies to each country after you name it
- Installs as an app on your phone, works offline

---

## Tech stuff

The whole game is one HTML file (`play.html`) with no build step. Seemed like the right
call for something this simple. `/` and `/play` both serve it. `about.html` (at `/about`) is the
page with the story and the modes, and shares nothing with it but a colour palette.

- [MapLibre GL JS](https://maplibre.org/) for the map — native globe projection, with a
  flat Mercator toggle for weaker devices. (This replaced Globe.gl/Three.js, which drew
  every country as its own mesh and crawled at 3–4 FPS on a Chromebook.)
- [Natural Earth GeoJSON](https://github.com/nvkelso/natural-earth-vector) for country shapes
- Service worker for offline support
- Vitest for unit tests on the matching and storage logic (`npm test`)
- [Capacitor](https://capacitorjs.com/) wraps the same files for the iOS and Android builds
- Hosted on a Cloudflare Worker (`worker/`), which serves the static files and the one
  server-side piece: a leaderboard in Cloudflare D1 that stores three initials and a
  score, nothing else.

To run locally:

```bash
npx serve .
```

That serves the landing page at `/` and the game at `/play.html`. For the real `/play`
route and the leaderboard, use `npx wrangler dev` instead, after creating the local
database once with `npm run db:migrate:local`.

---

*Made by [Egan Cheung](https://themillrace.ca)*
