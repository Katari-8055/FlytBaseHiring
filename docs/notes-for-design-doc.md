# Notes for the design document

Bullet notes only. Check every number against `matrix-results.md` before you quote it.

## How the work was structured and directed

- One long autonomous run, directed by a staged brief: gap analysis, core, bug flags, tester, matrix, extras, handover.
- A first version existed before the requirements arrived. Stage 0 compared it with `requirements.md`: of 25 requirements, 6 Done, 13 Partial, 6 Missing; of 34 moments, 4 Done, 15 Partial, 15 Missing.
- Stage 1 closed that gap. Requirements won over every earlier assumption.
- Each stage ended with typecheck, tests, a healthy stack, a log entry and a commit.
- Rules given to the agent: never claim without running, never hide a failure, no new services or database.

## Architecture

- Starter kit kept: React, Vite, Zustand, Cesium, Express, socket.io, MediaMTX, simulator. UI not redesigned.
- Actions by HTTP, news by one private socket topic per participant, filtered on the server.
- Event record: `{id, seq, type, actor, at, payload}`; snapshot plus live events; gaps fetched by `seq`.
- Idempotency: the client chooses ids; join and start carry a key.
- Access: invite token, owner key, participant key, review token.
- Freshness: five states, one config, judged by the age of the data on a ticking clock; video by frames.

## Simplifications

- In memory; no accounts; self-declared roles (owner needs the key).
- Telemetry, video and control panel not protected.
- No camera footprint, ownership handover or step-through replay.
- Chrome only.

## Tester design

- Separate folder, own dependencies (playwright-core, socket.io-client, tsx), imports nothing from the product.
- Truth against screen: own socket, own participant, HTTP and control API versus `data-*` attributes and video frames.
- Rules by meaning, not by exact text or pixels.
- Layers: hard rules; fault scenarios; judge (frame difference; optional model call, off, never used).
- Evidence per non-pass: screenshots, Playwright trace, console, failed requests, API calls, socket messages, steps.
- Verdicts: HEALTHY, UNHEALTHY, INCONCLUSIVE. Flaky is never a pass.

## Levels and categories covered

- L1, one user: joining, buttons, layouts, loading and error states, keyboard, full journey.
- L2, screen matches data: same drone everywhere, map position, unknown and missing fields, late readings, five states, faults.
- L3, many users and time: exactly-once, privacy, late join, reconnect, presence, ending, record, 10 minute session.

## The bugs, with requirement ids

- L1: double_join (FR-1.3), early_success (FR-4.2, 4.3).
- L2: wrong_drone_data, video_mismatch (FR-3.2), frozen_live, stale_looks_live (8.1), warning_hidden (FR-3.2), slow_keeps_video (8.3), summary_outdated (7.6).
- L3: pin_twice (FR-4.3), reconnect_dupes (8.3), history_order (8.5), dm_leak (FR-4.2), ended_still_open (FR-1.5, 8.4), record_editable (FR-5.3), history_missing (FR-5.2), old_area_current (6.2), ghost_presence (FR-1.4), non_owner_end (FR-1.5), receipt_early (6.4), request_stuck (6.5), photo_dropped (FR-4.1).

## Real problems the testing found (good material)

- The record could miss a drone coming back if the incident ended within half a second.
- A busy page could over-correct its clock and show every drone as old.
- Offline, the video could keep saying Live until the socket noticed.
- In the tester: age measured after a slow screen read; trusting arrival order for delayed messages.

## How cost and flakiness are controlled

- No paid AI calls. Model judge off by default, cached by hash, logged.
- Condition waits with limits taken from the app's published config, plus a margin.
- Fresh incident, reset simulator and new browsers per scenario.
- Up to 3 attempts; traces only on retries, because tracing a 3D map is slow.
- Map imagery blocked (not under test).

## Tools and models

- Claude Code (Claude Sonnet 5.5) wrote the code, the tester and these notes. Add your own part: the brief, the review, your decisions.
- Docker Compose, Node 22 or newer, TypeScript, vitest, playwright-core with installed Chrome.

## Honest limits to state

- The same agent wrote the bugs and the tester. The tester is blind to the flags, but not to the author's ideas.
- One machine, one browser, no real mobile network.
- Some checks depend on `data-*` attributes added for testing.

## With two more weeks

- Persist the record; operator login that also guards telemetry, video and faults.
- Ownership handover and step-through replay.
- Real phones, Safari and Firefox; throttled mobile network profiles.
- Bugs written by someone else, to measure the tester fairly.
- Visual checks of the map canvas; run the tester in CI.
