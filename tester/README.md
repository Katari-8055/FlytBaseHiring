# Cockpit tester

Tests the running app the way users meet it: real browsers, the HTTP API and its own sockets.
It reads nothing from the app's source.

## Run

```bash
docker compose -f docker-compose.yml up -d --build   # production images: lighter for the test browsers
npm install --prefix tester                          # once; uses the Chrome already installed
npm run qa                                           # everything, including the 10 minute session
npm run qa:quick                                     # without it (reported as NOT RUN)
npm run qa -- -- --only=L1-01,L3-02                  # chosen scenarios
```

Exit code: 0 HEALTHY, 1 UNHEALTHY (a repeatable product problem), 2 INCONCLUSIVE.
The report is `tester/results/<time>/report.html`. Each non-pass keeps screenshots, a Playwright trace
(`npx playwright-core show-trace <file>`) and `evidence.json` with steps, expected and actual.

Settings: `QA_APP`, `QA_API`, `QA_HEADED=1`, `QA_TILES=1` (load map imagery), `QA_SOAK_MINUTES`.

## How a verdict is reached

```
for each scenario:
    clear faults, reset the simulator, wait until every drone is sending
    make a new incident, open the people it needs
    act, and compare SCREEN with TRUTH (or with a rule), waiting on conditions
    if not passed: run it again (3 times at most)
        same check fails twice   -> FAILED, product bug
        passes sometimes         -> INCONCLUSIVE, flaky
        never gets far enough    -> INCONCLUSIVE, environment or tester failure
```
