# Changelog

Everything built in Fantasy GM Assistant, newest version first. Each entry links to the pull request (PR) that added it.

## V2.0: AI Analyst Layer (December 28, 2026)

**Architecture:** the GitHub Pages frontend does all the math and the rule-based verdict in the browser. **Get AI Breakdown** sends those exact numbers to a Cloudflare Worker, which holds the AI key as a secret and asks the AI for a grounded explanation. The key is never in the public code.

### Ticket 11: Connect the site to the live Worker
- `fetchAIBreakdown` now makes a real `fetch` POST to the Worker (`AI_PROXY_URL`) in place of the 600ms mock.
- A 12-second `AbortController` timeout means the button never gets stuck on "Thinking...".
- Any network error, timeout, non-200 status or empty answer shows the friendly fallback, and the rule-based verdict stays valid.
- The box title is now "AI Breakdown" (no more "demo").
- README has a new Architecture section.

### Fix: AI Breakdown timing out
- Found in live testing: the Worker accepted the request (preflight 204), but the AI took more than 12 seconds, so the site gave up.
- The Worker now asks Gemini for `reasoning_effort: "minimal"` (less hidden "thinking" time) and allows 1024 tokens.
- The Worker's own timeout is now 10 seconds, shorter than the site's 12, so it can send back a clean error and log the reason.
- Follow-up: the provider rejected `"minimal"` within 0.2 seconds, so the Worker now uses `"low"`. Errors now log the provider's own message, and the 502 response includes `upstreamStatus` (for example 400 or 429) for easier debugging.
- Follow-up 2: even on "low", `gemini-3.8-flash` took over 10 seconds. Switched to Google's fastest model, `gemini-3.5-flash-lite`, and removed the `reasoning_effort` setting.

### Ticket 9: AI Breakdown button with a mock response
- A **Get AI Breakdown** button appears under the verdict after a comparison.
- `buildAIPayload` packages the exact calculated stats, notes, injury status, goal and rule-based verdict into one object, ready to send to a serverless function in Ticket 10.
- `fetchAIBreakdown` is a **mock** for now. It waits 600ms and returns 3 sentences built only from the payload's numbers. There are no API keys and no network calls.
- Loading state ("Thinking...", button disabled), a friendly error message if it fails, and the button always comes back.
- The AI answer is cleared on Clear, on an error, or when a new comparison runs, including if one starts while the AI is still "thinking".

### Ticket 10: Cloudflare Worker AI proxy (`worker.js`)
- A standalone Cloudflare Worker that receives the payload from `buildAIPayload` and asks an AI model to explain it. The website isn't connected to it yet.
- The API key is read only from the Cloudflare secret `AI_API_KEY` and is never in the code.
- CORS is limited to `snapcountlab.github.io`, plus localhost for testing. `OPTIONS` preflight returns 204, and requests from other websites get 403.
- Every field is validated (400 on bad JSON or missing data), and long text is trimmed before it reaches the AI.
- A strict "grounded" system prompt: 3–4 sentences, only the provided numbers and notes, it respects Out / Injured, agrees with the rule-based pick, and treats notes as data rather than instructions.
- Uses an OpenAI-compatible endpoint, Gemini by default. Switching providers means changing 2 constants.
- 15-second timeout. Any upstream failure returns a clean 502 so the site can fall back to the rule-based verdict.

### Fix: mock AI answer follows the goal
- Found in QA: on Boom Ceiling, the demo still praised the steady player while the verdict picked Boom/Bust.
- Sentence 2 now focuses on the higher floor for Safe Floor and the higher ceiling for Boom Ceiling. Sentence 3 names the verdict's actual pick.
- The payload now includes `recommendedPlayer`, the verdict's pick or `null`, so the real AI in Ticket 10 gets it too.

## V1.5: Smarter Context & UX (December 25, 2026)

### Ticket 6: Injury-aware matchup notes ([#9](https://github.com/snapcountlab/fantasy-gm-assistant/pull/9))
- New `detectInjuryStatus(note)` reads each player's matchup note and returns `out`, `questionable` or `healthy`.
- The verdict never recommends a player flagged as out, and it says so even if that player's numbers were better.
- If both players are out, it suggests finding a healthy waiver option instead of picking one.
- A questionable pick keeps the stats-based recommendation and adds a "check their status before kickoff" warning.
- Whole-word matching, so "first" doesn't count as "IR". "Healthy" and "cleared" mean healthy, and "healthy scratch" means out.

### Fix: football phrases aren't injuries ([#10](https://github.com/snapcountlab/fantasy-gm-assistant/pull/10))
- Found in QA: "lines up out wide" was counted as out. Added a list of football phrases to ignore.

### Ticket 7: Floor-to-ceiling range bar ([#11](https://github.com/snapcountlab/fantasy-gm-assistant/pull/11))
- Each result card shows a slim bar: a gray track for the shared scale (lowest floor to highest ceiling of both players), a blue fill from floor to ceiling, and an orange dot at the average.
- Both players use the same scale, so the bars can be compared side by side.
- Labels underneath show Floor, Avg and Ceiling.
- If every score is identical, the dot is centered at 50% instead of dividing by zero.

### Ticket 8: Quick tag buttons ([#12](https://github.com/snapcountlab/fantasy-gm-assistant/pull/12))
- Four pill buttons under each matchup note: Good matchup, Tough matchup, Questionable (amber) and Out / Injured (red).
- A click adds the tag to the note with ", ", never adds the same tag twice, and never overwrites what you typed.

### Change: typed "out" no longer counts as injured ([#13](https://github.com/snapcountlab/fantasy-gm-assistant/pull/13))
- Product decision: the plain word "out" caused too many false alarms in football talk. The **Out / Injured** tag is now the way to mark a player out. Typed "injured", "IR", "inactive" and "healthy scratch" still count.
- Removed the football-phrase list from #10, since nothing needs it anymore.

## V1.0: MVP (December 20–23, 2026)

### Ticket 1: Score parser & stats engine ([#1](https://github.com/snapcountlab/fantasy-gm-assistant/pull/1))
- `parseScores` turns messy text like `"10, abc, , 20, 15"` into clean numbers and skips junk.
- `calculateStats` returns count, average, floor, ceiling, standard deviation and coefficient of variation.
- Friendly error instead of `NaN` when there are fewer than 2 valid scores.
- Console tests that print PASS/FAIL.

### Ticket 2: Inputs, goal selector & Try Example ([#2](https://github.com/snapcountlab/fantasy-gm-assistant/pull/2))
- Player A/B boxes (name, scores, matchup note), the Safe Floor / Boom Ceiling selector, and the Compare Players button.
- The Try Example button fills in Steady RB vs. Boom/Bust WR and runs the comparison in one click.
- Errors name the player that failed.
- Found in QA: the parser now also accepts `14.2 pts` and space-separated scores like `10 20 30`.
- Added a 🏈 tab icon, which removed a harmless favicon 404 error.

### Clear button ([#3](https://github.com/snapcountlab/fantasy-gm-assistant/pull/3))
- Requested in QA: one click empties both players, the results and any error.

### Ticket 3: Rule-based analyst verdict ([#5](https://github.com/snapcountlab/fantasy-gm-assistant/pull/5))
- `generateVerdict` writes a 2–4 sentence recommendation using only the calculated numbers.
- Safe Floor picks the higher floor and Boom Ceiling picks the higher ceiling. A difference of 0.5 points or less counts as a tie.
- The verdict says whether the pick is the steadier or the more boom-or-bust player, and repeats the user's matchup note.
- If every number is identical, it honestly says "too close to call".

### Fix: Safe Floor tiebreaker ([#6](https://github.com/snapcountlab/fantasy-gm-assistant/pull/6))
- Found in QA: `10, 10, 10` vs. `10.3, 20, 30` recommended the player averaging 10 over the one averaging 20.1.
- New order: floor, then average, then consistency. When floors tie, the extra swing is all upside.

### Ticket 4: Cards & mobile styling ([#7](https://github.com/snapcountlab/fantasy-gm-assistant/pull/7))
- Added `style.css`: centered layout, cards, blue/orange/outline buttons, a verdict banner and a red error box.
- Cards sit side by side on desktop and stack on phones.
- Green highlights show who wins Average, Floor, Ceiling and Consistency (no highlight on ties).

### Ticket 5: Edge-case QA & README ([#8](https://github.com/snapcountlab/fantasy-gm-assistant/pull/8))
- Audited 6 edge cases. Fixed one bug: very long names or links made the phone page scroll sideways.
- Names are capped at 40 characters and notes at 120.
- Tests now run only when you type `runTests()` in the Console, not on every visitor's page load.
- Wrote the README.
- **V1.0 launched on GitHub Pages.**
