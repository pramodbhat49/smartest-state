# Smartest State: which state in India is smartest?

A 1-vs-1 quiz between Indian states: 5 questions, 12 seconds each, against a real player from
another state. Players are anonymous; only states are shown. States are ranked by their share of
correct answers once they have 50 games.

Runs entirely on Cloudflare: one Worker serves the site from `public/` and the game API under
`/api/*`, with D1 (SQLite) for questions, sets and totals, KV for the kill switch and sponsors,
Cloudflare's cache for the leaderboard, and Turnstile for bots.

**Built to write little.** A game writes the database about 4 to 5 times in all: once to take a
slot (or create a set) and once to save the finished game, plus its share of the once-a-minute
totals and cleanup. Between those, the game's progress (step, server clock, answers, answer key,
opponent's recorded game) travels with the phone in a token encrypted with your `SECRET`, so the
phone can't read or change it. Per-state and per-question totals are added up and written once a
minute; question stats are written once per set of 10 games.

## What's in here

| Path | What it is |
|---|---|
| `src/worker.ts` | API routes, sessions, Turnstile, kill switch, sponsors, admin endpoints, cron |
| `src/engine.ts` | Duel engine on D1: question sets, challenger/opener matching, answers, results, once-a-minute stats job |
| `src/seal.ts` | Encrypts and checks the game token (AES-GCM) |
| `src/logic.ts` | Pure rules (timing, duel winner, set picking, retire rule, leaderboard). All tested |
| `src/states.ts` | 28 states + 8 UTs with colour, code and share-line square |
| `src/geo.ts` | Guesses the player's state from Cloudflare's location for the request |
| `src/sponsors.json` | Sponsors: contact email, house ad (ResultsIQ) and up to 10 brands with logo, tagline and link |
| `public/sponsors/` | Sponsor logo files |
| `public/` | The site: home, state picker, duel, result, share card, leaderboard, about, privacy, and `review.html` for checking questions |
| `migrations/0001_init.sql` | D1 schema |
| `migrations/0002_state_h2h.sql` | state head-to-head table |
| `questions/bank.jsonl` | 44,321 live questions (passed automated checks and a second check; 2025-26 facts confirmed online, with the source in a `src` field). Questions taken out stay in the file marked `removed` |
| `questions/held-for-review.jsonl` | 123 questions held back, each with the reason (2 more new ones in `questions/fresh/new-held.jsonl`) |
| `questions/b25/` | How the December 2026 batch of 22,411 easier questions was written (guide, topic list, easy maths generator in `scripts/gen-maths-easy.mjs`). `questions/held-b25.jsonl` holds the 284 the second check held back |
| `seed/*.sql` | The bank as SQL for D1 (built by `npm run questions:sql`) |
| `scripts/` | Question tools (maths generator, checker, cross-check merge, seed builder) and an end-to-end smoke test |
| `test/` | 57 tests: rules plus the full engine on a real SQLite database, including a check that answers 1 to 4 write nothing |

## Run it on your computer

You need Node 22 or newer.

```bash
npm install
cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply smartest-state --local
for f in seed/questions-*.sql seed/meta.sql seed/removed.sql; do npx wrangler d1 execute smartest-state --local --file "$f"; done
npx wrangler dev
```

Open http://localhost:8787. In another terminal, `node scripts/smoke.mjs` plays a Karnataka opener
game and a Tamil Nadu challenger game against it and prints both results. The stats job runs
every minute on Cloudflare; locally trigger it with
`curl -X POST -H "authorization: Bearer dev-admin" localhost:8787/api/admin/cron`.

On your computer there is no location, so the site shows the state picker. To see the
"Playing for <state> · Change" line, run `npx wrangler dev --var DEV_REGION:Karnataka`.
It only works on localhost, so it can't affect the live site.

Tests: `npm test` (40 tests) and `npm run typecheck`.

## Deploy to Cloudflare (you run these with your own account)

1. Log in: `npx wrangler login`
2. Create the database and copy the `database_id` it prints into `wrangler.toml`:
   `npx wrangler d1 create smartest-state`
3. Create the KV namespace and copy its `id` into `wrangler.toml`:
   `npx wrangler kv namespace create KV`
4. Create the tables: `npx wrangler d1 migrations apply smartest-state --remote`
5. Load the questions (12 files plus the category sizes, a minute or two):
   `for f in seed/questions-*.sql seed/meta.sql seed/removed.sql; do npx wrangler d1 execute smartest-state --remote --file "$f"; done`
6. Turnstile: in the Cloudflare dashboard, Turnstile > Add widget (Managed mode), with hostnames
   `smarteststate.in`, `www.smarteststate.in` and your `*.workers.dev` address.
   Put the site key in `wrangler.toml` as `TURNSTILE_SITE_KEY`, then:
   `npx wrangler secret put TURNSTILE_SECRET`
7. Two more secrets (any long random strings, for example from `openssl rand -hex 32`):
   `npx wrangler secret put SECRET` and `npx wrangler secret put ADMIN_TOKEN`
8. Fill in two things: your tip link (`TIP_URL` in `wrangler.toml`, for example
   `https://buymeacoffee.com/yourname` or a Topmate page; `TIP_LABEL` sets the words, default
   "Buy me a coffee") and the sponsor contact email (`contactEmail` in `src/sponsors.json`).
   Either can stay empty: the tip link and the email line simply don't show.
   `SITE_NAME` in `wrangler.toml` is already "Smartest State".
9. Deploy: `npx wrangler deploy`. It prints a `*.workers.dev` address you can test on straight
   away. Then attach smarteststate.in as in "Your domain" below.
10. Check it: `node scripts/smoke.mjs https://your-address` (it will need a real Turnstile
    token once Turnstile is on, so run it before step 6 or play by hand).
11. Billing guardrails: stay on the free plan at launch (it stops at 100,000 requests a day
    instead of charging). Before you move to the $5 paid plan, set usage notifications under
    Account > Notifications.

### Updating the live site

When a change adds a file in `migrations/`, apply it before or with the deploy. It only adds what is
new and skips what is already there:

```
npx wrangler d1 migrations apply smartest-state --remote
npx wrangler deploy
```

`public/_headers` makes browsers check for a new `app.js`, `style.css` and pages on every load, and
the `?v=` on those links in the HTML files is a second guard: change it (any new value) when you
change `app.js` or `style.css`.

`0002_state_h2h.sql` (21 Dec) adds the state head-to-head table. If the code goes out before the
migration, games and rankings carry on as normal; the head-to-head card just stays hidden, and duels
played in that gap are not in the head-to-head.

## Your domain: smarteststate.in

Share links, the X post and the share image already use `https://smarteststate.in` (`SITE_URL` in
`wrangler.toml`), even while you test on localhost or workers.dev.

1. **Add the domain to Cloudflare:** dashboard > Add a domain > `smarteststate.in` > Free plan.
   Cloudflare shows two nameservers, such as `xxx.ns.cloudflare.com`.
2. **Point GoDaddy at Cloudflare:** in GoDaddy, My Products > smarteststate.in > DNS >
   Nameservers > Change nameservers > "I'll use my own nameservers", enter the two Cloudflare
   nameservers and save. If DNSSEC is on in GoDaddy, turn it off first. Cloudflare emails you when
   the domain is Active, usually within an hour, sometimes up to 24 hours.
3. **Attach it to the site:** in `wrangler.toml`, uncomment the `routes` lines (smarteststate.in
   and www.smarteststate.in) and run `npx wrangler deploy`. Cloudflare creates the DNS records and
   the HTTPS certificate itself. (Or in the dashboard: Workers & Pages > smartest-state > Settings >
   Domains & Routes > Add > Custom domain, once for each name.)
4. **Send www to the main address:** Rules > Redirect Rules > Create rule > template "Redirect from
   WWW to root". Free, and no code involved.
5. **Check:** open https://smarteststate.in, play a game, and tap Post on X to see the link.

## Running it

- **Kill switch:** `npx wrangler kv key put --binding KV paused 1 --remote` pauses new games
  ("Lots of players right now, try again in a minute"). Remove with `kv key delete ... paused`.
- **Sponsors:** see the next section.
- **Retired questions:** the stats job retires a question once 50+ answers put it above 95% or
  below 40% correct. Below-40% ones often have a wrong key or a confusing option, so review them:
  `curl -H "authorization: Bearer $ADMIN_TOKEN" https://your-site/api/admin/questions?status=retired_low`
  Put one back: `curl -X POST -H "authorization: Bearer $ADMIN_TOKEN" -H "content-type: application/json" -d '{"id":123,"status":"live"}' https://your-site/api/admin/question`
- **Reported questions:** `GET /api/admin/reports` (same header) lists the most-reported ones.

## Sponsors

Ten sponsor slots. ResultsIQ always holds one, and up to 9 paid brands take the rest. Games
rotate only among the filled slots, so early sponsors get a bigger share: ResultsIQ plus 1 brand
means half each, and with all 10 filled each gets a tenth (about 100 of every 1,000 games).

A game's sponsor shows as one line on the match intro and as a card on the result screen, right
after the score and before "Your answers", with its logo, tagline, an optional details line and a
Visit button. The home page shows one brand in turn. Never on questions or the share image. Under
the home page's sponsor card the site shows "9 of 10 sponsor slots open" and your contact email;
the number drops by itself as you add brands, and the line disappears when all 10 are taken.

**Where it's kept:** `src/sponsors.json` (deployed with the site), or the same JSON in KV under the
key `sponsors`, which overrides the file without a redeploy. It has three parts:

- `contactEmail`: shown to brands. Until you replace `REPLACE_WITH_SPONSOR_EMAIL`, no email shows.
- `house`: ResultsIQ, which always holds one slot.
- `brands`: the paid brands, up to 9, in slot order.

Each brand supplies:

| Field | Limit | Notes |
|---|---|---|
| `name` | 30 characters | Shown as "Sponsored by <name>". Also the key its numbers are counted under, so keep it the same for the whole deal |
| `tagline` | 60 characters | One line in the brand's own words |
| `logo` | file under 100 KB | Square, 256×256 px or larger, SVG or PNG (WebP and JPG work too). Put it in `public/sponsors/` and use `/sponsors/<file>`, or give an https URL |
| `link` | https only, 300 characters | Add `utm_source=smarteststate` so the brand can see the visits |
| `details` | 120 characters, optional | One more line on the result screen card, such as an offer |
| `line` | 90 characters, optional | Longer sentence; defaults to "This game is sponsored by <name>" |

A brand that is missing a field or breaks a limit is skipped, so one bad entry never breaks the slot.

- **Add a brand:** copy its logo into `public/sponsors/`, add an entry to `brands` in
  `src/sponsors.json`, run `npm test` (it checks every entry and that each logo file exists and is
  under 100 KB), then `npx wrangler deploy`.
- **Replace a brand:** edit its entry (and logo file) the same way. Use a new logo file name
  when the logo changes, so phones don't keep the old one from cache.
- **Remove a brand:** delete its entry. Its past numbers stay in the report.
- **Without a redeploy:** put the whole JSON in KV:
  `npx wrangler kv key put --binding KV sponsors "$(cat my-sponsors.json)" --remote`.
  Logos used this way must be https URLs (files in `public/` change only with a deploy).
  Delete the key to go back to `src/sponsors.json`. Changes show within about two minutes.

**Numbers for brands:** every finished game records which sponsor it showed, and the
once-a-minute job adds them up per brand per day (India time) with no extra writes per game.
Read them with:
`curl -H "authorization: Bearer $ADMIN_TOKEN" "https://your-site/api/admin/sponsors?days=30"`
It returns each brand's totals and a row per day: `games` (finished games it sponsored: its line
on the match intro plus its card on the result screen) and `clicks` (taps on Visit on the result
screen, counted once per game, one database write each). Home page views and taps there aren't
counted.

## Sharing and tips

- **Post on X:** the result screen has its own "Post on X" button on every device, next to Share,
  including while an opener waits for a challenger. It opens X's post box (the X app on phones)
  with the result line, #SmartestState and the site link filled in. Share keeps the phone's own
  share sheet (WhatsApp, Instagram, saving the image and so on).
- **Tip link:** set `TIP_URL` in `wrangler.toml` to any https page (Buy Me a Coffee, Topmate,
  Razorpay page) and redeploy. It shows in the footer and once, gently, after a player's 10th game.
  Change `TIP_LABEL` for different words. No code change is needed.

## Ranking page numbers

- **Games played:** the total across all states shows above the ranking, from the once-a-minute
  totals.
- **Playing now (off at launch):** set `SHOW_PLAYING_NOW = "1"` in `wrangler.toml` and deploy to
  show "N playing now" beside it. It counts games started in the last 90 seconds and not yet
  finished, read from the open question sets once a minute, so it is honest and lags by up to a
  minute. No websockets and no extra writes per game. Cost when on: one row write a minute for
  the ranking (about 44,000 a month) plus reading the open sets each minute, both far inside the
  paid plan's included amounts. Switch it on once there are usually 20 or more people playing,
  since a small number can put people off.

## Game rules as built

- State: the site guesses it from Cloudflare's location for the request and shows
  "Playing for <state>" with a Change button before the first game. If there's no guess
  (outside India, or the region is unknown) the player picks from the list. The state can be
  changed freely until the first game; from then it stays for 30 days. The guess comes from the
  IP address, so on mobile data it is sometimes another state (carriers route traffic through
  hubs); that is why the Change button sits right under Play now.

- A set is 5 random questions from 5 different categories. Up to 10 players play it, each from a
  different state, then it retires and fresh sets take its place.
- About 9 in 10 games are challengers: the server picks an open set this device hasn't played,
  and that has nobody from the player's state (so nobody replays questions their state already
  played, even from a second browser or phone), and locks as opponent a finished game
  from another state (one nobody has challenged yet first). Two players from the same state are
  never paired. The opponent's recorded answer times play on the same clock.
- About 1 in 10 games (or whenever no set fits) opens a fresh set. That player sees
  "Waiting for your opponent…", then "Bihar is playing…" once a real challenger starts, then
  the result. "Next match" is always available; the pending result pops up later.
- Reveal: as soon as both have answered, or at 12 seconds.
- Duel winner: more correct answers; on a tie, less total time on the correct ones (a gap under
  0.05 s is a draw). The result screen shows both: "You 4/5 · 23.4 s, Bihar 4/5 · 27.1 s".
- State ranking: share of correct answers, shown from 50 games; duel win % beside it.
- Fair play: the answer key never reaches the phone readable (it is sealed in the token); a resent
  answer for the same question is refused (checked in Cloudflare's cache, per data centre); the
  server keeps the clock (12 s + 1.5 s network grace); one game start per device every 8 seconds;
  Turnstile at the start of a visit; games with 3+ answers faster than 0.4 s don't count for the
  state.
- Totals: the stats job runs every minute and counts games that finished up to 5 seconds before it
  runs. Cloudflare keeps the leaderboard 30 seconds and the browser keeps nothing, so a refresh
  shows new games within about a minute and a half at most.

### State head-to-head

After a duel the result reads state against state ("Karnataka beat Tamil Nadu 4–3"), with a card for
the two states' all-time record: wins, draws, a bar in both colours and who leads. The record lives in
`state_h2h`, one row per pair of states, which the minute job adds to, so it costs no extra writes per
game. The card counts the duel you just played even before the job has added it. Games flagged for
too many very fast answers don't count, the same as for the rankings. The X post and the share image
get an "All time" line once the two states have met more than once.

## Check questions yourself

A page for answering a random mix from the bank yourself, flagging bad questions and seeing your
score overall and by category. It needs your `ADMIN_TOKEN`, so nobody else can use it.

1. **On your computer:** run the site as in "Run it on your computer", then open
   http://localhost:8787/review.html and enter `dev-admin` (the token in `.dev.vars`).
   **On the live site:** open `https://your-site/review.html` and enter your real `ADMIN_TOKEN`.
2. Pick how many (300 by default, the same number from each of the six categories). Tick the
   12-second timer if you want it to feel like the game.
3. Answer each one. The right answer shows straight after. If a question is wrong, ambiguous, out
   of date or too long, tap that reason under it. Your progress is saved in the browser, so you can
   stop and carry on later.
4. At the end you see "You got 241 of 300 right: 80.3%" and a score per category. Tap
   **Download flagged.json**. Flags are also saved on the site:
   `curl -H "authorization: Bearer $ADMIN_TOKEN" https://your-site/api/admin/flags`
5. Take the flagged questions out of play:
   `node scripts/remove-questions.mjs flagged.json`
   It marks them removed in `questions/bank.jsonl` (they stay in the file so the others keep their
   place) and writes `seed/removed.sql`. Then apply it to the live site:
   `npx wrangler d1 execute smartest-state --remote --file seed/removed.sql`
   To take out just one or two: `node scripts/remove-questions.mjs 1234,5678`.
   A removed question is never served again. Games already in progress finish as they are.

If your score is far above what players get, the questions are too easy for a duel; the site also
retires questions automatically once 50+ players have answered them (above 95% or below 40% right).

## Adding questions

1. Write new questions as JSONL (`{"cat","q","o":[4],"a","d"}`) following
   `questions/WRITING_GUIDE.md` (question up to 90 characters, options up to 24).
2. `node scripts/check-questions.mjs new.jsonl new-passed.jsonl new-rejected.jsonl`
3. Run a blind second check (answer each question without the key) and keep only matches.
4. Append the survivors to `questions/bank.jsonl` with new, unused ids, then
   `npm run questions:sql` and load the `seed/` files again as in deploy step 5 (it's safe to
   load them all again: existing questions keep their stats and status), then
   `npx wrangler d1 execute smartest-state --remote --file seed/removed.sql`.
   New sets start using the new questions straight away.

More maths: `node scripts/gen-maths.mjs 5000 more-maths.jsonl 7` (a different seed gives
different questions; drop duplicates with the checker).
