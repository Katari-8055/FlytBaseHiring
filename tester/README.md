# Cockpit tester

Tests the running product the way its users meet it: real browsers, the HTTP API and its own sockets.
It imports nothing from the product, reads none of its source, and is told nothing about how it was configured.

## Run

```bash
docker compose -f docker-compose.yml up -d --build   # production images: lighter for the test browsers
npm install --prefix tester                          # once; uses the Chrome already installed
npm run qa                                           # everything, including the 10 minute session
npm run qa:quick                                     # without it (reported as NOT RUN)
npm run qa:quick -- -- --only=L1-01,L3-02            # chosen scenarios
```

Exit code: 0 HEALTHY, 1 UNHEALTHY (a repeatable product problem), 2 INCONCLUSIVE.
The report is `tester/results/<time>/report.html` (and `report.json`). Each non-pass keeps screenshots, a Playwright
trace (`npx playwright-core show-trace <file>`) and `evidence.json` with steps, expected and actual, console errors,
failed requests, API calls and the socket messages the tester received.

Settings: `QA_APP`, `QA_API`, `QA_HEADED=1`, `QA_TILES=1` (load map imagery), `QA_SOAK_MINUTES` (0 skips the long
session), `QA_AI=1` with `ANTHROPIC_API_KEY` (optional AI judge, off by default).

## Truth against screen

| Truth: channels the screen does not control | Screen: what a person sees |
|---|---|
| the tester's own socket on the telemetry topics | `data-testid` and `data-*` attributes |
| the tester joined as a participant, on its own private topic | video frames read from the player |
| the HTTP and control APIs, `GET /api/config/freshness` | layout geometry and screenshots |

A finding is a mismatch between the two, or a broken rule, judged by meaning: "a source silent for longer than the
Live limit must not be labelled Live", not "the label must read X".

## Layout of the code

```
src/harness     reset, readiness, condition waits (no fixed sleeps for the product)
src/users       one browser context per person: own storage, own location, phone viewport
src/truth       API, telemetry feed, observer participant, telemetry publisher
src/screen      reading the page and the video
src/checks      the rules, by level
src/scenarios   what is tried (L1 one user, L2 screen against data, L3 many users, time, failures)
src/faults      control panel actions
src/judge       picture comparison; optional AI, off by default
src/evidence    what is kept when something does not pass
src/report      report.json and report.html
```

## How a verdict is reached

```
for each scenario:
    clear faults, reset the simulator, wait until every drone is sending
    make a new incident, open the people it needs
    act, and compare SCREEN with TRUTH, waiting on conditions
    if not passed: run it again (3 times at most)
        same check fails twice   -> FAILED, product bug
        passes sometimes         -> INCONCLUSIVE, flaky
        never gets far enough    -> INCONCLUSIVE, environment or tester failure
```

An inconclusive result is never counted as passed. A run is HEALTHY only if every scenario that ran passed.

Anyone who has to be cut off gets a browser of their own: in Chrome, taking one context offline also affects the
other contexts of the same browser.
