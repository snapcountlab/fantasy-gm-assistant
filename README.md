# Fantasy GM Assistant

**[Live Demo Link](https://snapcountlab.github.io/fantasy-gm-assistant/)**

Fantasy GM Assistant helps fantasy football managers decide between two players, whether that's a start/sit call, a flex spot or a 1-for-1 trade. You paste each player's recent weekly fantasy scores, and the app works out who gives you the safer **floor** and who has the bigger **boom ceiling**. Because you paste your own league's scores, it works with any scoring format (PPR, 6-point passing TDs, 14-team leagues and more), and there is no login or league sync. All the math is calculated in plain JavaScript. A rule-based "analyst" then turns those exact numbers into a short recommendation based on what you need this week. It never makes up stats.

## Features (V1.0)

- **1-for-1 comparison:** enter weekly scores for Player A and Player B. Any number of weeks works (2 or more, 4 to 5 recommended).
- **Try Example button:** fills in two contrasting players and shows a full comparison in one click.
- **Goal selector:** choose *Need a Safe Floor* (you're favored) or *Need a Boom Ceiling* (you're the underdog).
- **Stats engine:** weeks counted, average, floor (worst week), ceiling (best week), standard deviation and coefficient of variation.
- **Forgiving input:** handles extra spaces, trailing commas, space-separated scores and labels like `14.2 pts`, and skips typos like `abc`.
- **Friendly errors:** if a player has fewer than 2 valid scores, you get a clear message that names the player, never `NaN` or a crash.
- **Grounded analyst verdict:** a 2 to 4 sentence recommendation built only from the calculated numbers, with clear tiebreakers.
- **Winner highlights:** green highlights show who wins Average, Floor, Ceiling and Consistency.
- **Mobile-friendly:** cards sit side by side on desktop and stack on phones, with no sideways scrolling.
- **Clear button:** resets both players in one click.

## How to Use

1. Open the [live demo](https://snapcountlab.github.io/fantasy-gm-assistant/) and click **Try Example** to see how it works.
2. Click **Clear**, then type two players' recent weekly scores, separated by commas (for example `12.4, 14.1, 11.8, 13.5`). Names and matchup notes are optional.
3. Pick your goal: **Safe Floor** or **Boom Ceiling**.
4. Click **Compare Players** and read the verdict, then check the stat cards to see the numbers behind it.

## Tech Stack

- Plain **HTML**, **CSS** and **vanilla JavaScript**: just `index.html`, `style.css` and `app.js`.
- No frameworks and no build tools.
- Hosted free on **GitHub Pages**.
- Optional AI Breakdown through a **Cloudflare Worker** (`worker.js`).

## Architecture (V2.0)

```
Browser (GitHub Pages)                Cloudflare Worker               AI provider
index.html + app.js  --stats JSON-->  worker.js (holds API key)  -->  (Gemini by default)
                     <--breakdown---                             <--
```

- **All math and the main verdict run in your browser**, in `app.js`. They work even if the AI is down.
- **Get AI Breakdown** sends only the numbers `app.js` already calculated, plus your notes, to the Worker.
- **The Worker** keeps the API key as a Cloudflare secret, so it is never in this repo. It checks the request, tells the AI to stick strictly to the provided numbers, and sends back a short explanation.
- If the AI fails or takes more than 12 seconds, the site shows a friendly message, and the rule-based verdict still stands.

### Running the tests

Open the site, press **F12** (or **Cmd + Option + J** on a Mac), go to the **Console** tab, type `runTests()` and press Enter. Every test should say `PASS`.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for everything built so far, ticket by ticket.

## Future Roadmap

- **V1.5:** a visual floor-to-ceiling range bar, quick matchup/injury tags, and a percentile-based floor for longer score histories.
- **V2.0 (done):** an AI analyst layer that turns the calculated stats and matchup notes into a sharper breakdown, through a Cloudflare Worker so the API key stays hidden.
- **V3.0:** multi-player trades (2-for-2, 3-for-1), roster and bye-week awareness, optional read-only league import, and shareable comparison cards.
