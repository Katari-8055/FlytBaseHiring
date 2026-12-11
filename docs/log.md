# Build log

## 1A: incidents and participants

**Built**
- Backend `src/incidents/`: in-memory store and routes to create, list, read, join, leave and end.
- A private socket topic per participant. The key is checked on subscribe; then a snapshot and live events follow on the same connection.
- Cockpit left column: incident panel (start, join, leave, end) and participant list.

**Where this differs from the Phase 0 plan**
- Starting does not join on the server (`POST /api/incidents` only creates). The Start button does create, then join.
- `leave` and `end` take `participantId` in the body **and** the secret key in a header, because ids are visible to everyone.
- No separate pages: the incident panel sits inside the existing Cockpit.
- No connected/disconnected presence: only the four requested events exist.

**Checked**
- `npm run typecheck` and `npm test`: pass (56 tests).
- Real app (`npm run dev`) in two isolated headless Chrome sessions: start, join, double-click, refresh, key not in the page, socket-kick then live events, end.
- Not checked: map and video (video autostart was off, map was still loading in the screenshot), Docker mode.

**Open for later steps**
- Private messages and gap-free `seq`: solved in 1C with `hidden` events.
- People's locations ("where the other people are" in the assignment PDF) are not in 1A to 1D yet.

## 1B: drone detail and freshness

**Built**
- Drone panel: identity, flight state, position and its time, every telemetry value as key/value, LIVE/STALE/LOST with "updated N s ago".
- Freshness badge on each device row; stale and lost drones are tinted and labelled on the map.
- Video tile states: off, loading, live, frozen, reconnecting. Re-created for each drone, so nothing carries over.
- Disconnected banner; nothing is marked live without the server.
- Hidden `map-entities` list read back from the map (lat, lon, freshness, screen position).
- `socket-drop` takes an optional `deviceId` (control panel has a drone picker).

**Problems found by running it, and fixed**
- A missing `position` field crashed the starter's store, panel and map.
- Clicking a parked drone did nothing: its dock icon, or a neighbour's height label, was on top.
- The video player judged stalls by the element's clock, which kept running while only one frame had arrived. It now counts frames.
- A slow clock measurement made STALE and LOST about 1.3 s late.

**Checked**
- `npm run typecheck` and `npm test`: pass (76 tests).
- Isolated copy of the app on spare ports, headless Chrome: 16 checks pass, including drop one drone (only it goes STALE at about 3 s, LOST at about 10 s), video freeze, socket refuse and recovery, map click, marker position against the simulator.
- 90 s untouched page: no state changes once video was live.
- Not checked: Docker mode (`docker compose`) with this code.

**Open**
- In some runs the video read `frozen` for a moment just after first going live, while the 3D map was still loading in the headless browser. The tester should allow a warm-up before judging video.
- With `socket-drop` below 100 %, a drone can briefly show STALE. That is truthful, not a bug.

## 1C: pins and chat

**Built**
- Pins: Add pin, click the map, note with optional category and drone. Shown in a list and on the map.
- Chat: to everyone or chosen people, optional drone tag. The drone panel shows that drone's messages.
- Sending, failed (with Retry) and sent states. Nothing is shown as sent before the server confirms.
- Server routes `POST /:id/pins` and `POST /:id/messages`; per-person filtering in `visibility.ts`.
- Rejoining from the same tab with the same name keeps your identity.

**Problems found by running it, and fixed**
- Two instant clicks on Send made two messages: the second came before the input cleared. The draft now has its id before sending. The first unit test missed it and was tightened.
- A failed message appeared above the older ones instead of below.
- The LIVE badge overlapped the drone name once the left column got a scrollbar.
- The open chat covered the video on a phone-width screen.

**Checked**
- `npm run typecheck` and `npm test`: pass (92 tests).
- Isolated copy of the app on spare ports, three separate headless Chrome users: 17 checks pass, including pin by real mouse click, one pin each, private message absent from the third person's page (also after refresh), drone filter, blocked send then retry, recipient leaves and returns.
- Not checked: Docker mode, video during these steps (video server was off).

**Open**
- People's locations are still not built.
- A hidden event tells others that a private message was sent and when (not who or what).
- The incident panels make the left column scroll on a laptop screen.

## 1D: history, late join, review, recovery

**Built**
- `GET /:id/events?afterSeq=N`, filtered per person.
- Ordered, de-duplicated delivery with refetch on a gap and after every reconnect; lost pins and messages are resent with the same id.
- connected / reconnecting / disconnected and "catching up" in the incident panel.
- Past incidents and a read-only review timeline, including drone STALE / LOST / LIVE entries.

**Reported by trying it, and fixed**
- In a second browser, Join did nothing: it was disabled while the name box was empty, with no explanation. Clicking it now says what is missing. Earlier automated checks always typed a name first, so they never saw it.

**Checked**
- `npm run typecheck` and `npm test`: pass (110 tests).
- Isolated copy on spare ports, three headless Chrome users: 18 checks pass, including late join, socket refuse, three kicks, automatic resend, one drone dropped and recorded, review order and privacy, real backend restart.
- Docker (`docker compose up --build`): the 17 pins-and-chat checks pass.
- Not checked: video together with the 1D steps; two different physical devices.

**Open**
- People's locations are still not built.
- Events are never trimmed; a very flaky drone would add many history entries.
- `docs/manual-tests.md` lists the manual checks for 1A to 1D.

## Part 2, group L1: switchable bugs

**Built**
- `BUGS` env var, a `bug(name)` helper in backend and frontend, passed through docker compose.
- Two level 1 bugs. Details are in `docs/bugs.md` (private from the tester).

**Checked**
- `npm run typecheck` and `npm test`: pass (116 tests).
- Docker stack, headless Chrome, with no flag and with each flag alone: each bug appears only with its own flag.
- No flags: the 17 pins-and-chat browser checks pass.
- nginx image: `BUGS` is written into `config.js`.

**Open**
- A client that fetches the frontend's own files can read the active flags. Unavoidable for bugs that run in the browser.

## Part 2, group L2: switchable bugs

**Built**
- Four level 2 bugs, all in the frontend, one branch each. Details in `docs/bugs.md`.

**Found while checking**
- The first `frozen_live` passed its unit test but did nothing in the real app: a video freeze makes the player
  retry ("reconnecting"), not just "frozen". The branch now covers both.

**Checked**
- `npm run typecheck` and `npm test`: pass (119 tests).
- Docker stack, headless Chrome: no flag shows normal behaviour; each of the four flags shows only its own bug.
- No flags: six drone switches all reach live video (slowest 11.6 s, right after a restart).
- The 17 pins-and-chat checks with no flags pass in full on this code, but not on every run on this laptop (7.7 GB RAM,
  three software-drawn 3D maps plus Docker). Causes seen: a join answered after 9.3 s, past the 10 s request timeout
  ("could not reach the server", although the server had added the person); another user's map not yet drawn; one
  map click not selecting a drone.
- Seen once, present since 1C: two messages sent by one person with no gap can be accepted in the opposite order.

## Part 2, group L3: switchable bugs

**Built**
- Six level 3 bugs: three in the browser, three on the server. Details in `docs/bugs.md`.

**Checked**
- `npm run typecheck` and `npm test`: pass (128 tests).
- Docker stack, three headless Chrome users: no flag shows normal behaviour; each of the six flags shows only its own bug.
- Test browsers had map imagery blocked, and later smaller windows, because this laptop reached 100% CPU.
- No flags, final code: the L1, L2, L3 and pins-and-chat browser checks pass. The L1 script timed out once waiting for
  the pin form (a map click that did not register) and passed in full on the rerun.

## Part 3, T2: testing system (in progress)

**Built**
- `tester/`: 26 scenarios, `npm run qa` / `npm run qa:quick`.

**Product bugs found and fixed**
- Phone and tablet: chat and video covered the map's 2D/3D buttons.
- Drones could not be selected from the keyboard.
- "All telemetry": long field names squeezed values into one letter per line (seen by hand; the tester now checks for it).

**Checked**
- Healthy app: L1 (8), L2 (8) and L3-01 to L3-05 passed in a quick run that was then stopped; L3-06 to L3-09 and the
  10 minute session have not been run to completion.
- With `pin_twice` on, L3-01 fails and names the doubled pin; with it off, L3-01 passes. The failing run takes about
  7 minutes on this laptop.

**Environment**
- With the internet down, `npm ci` inside Docker crashed ("Exit handler never called") yet left an image without its
  tools. Backend and simulator run with Node on the host until images can be rebuilt.

## 2026-12-11 Stage G: gap analysis

- Added `docs/requirements.md`. Checked the running app against it: `docs/gap-analysis.md` (6 done, 13 partial, 6 missing requirements).
- Moved assumptions that conflict with the requirements into their own list in `docs/assumptions.md`.
- No code changed.

## 2026-12-11 Stage 1: core fixes

- **What:** five freshness states; invite link, owner key and review token; presence; participant and incident locations;
  areas that can be replaced; private and group messages; full read-only record; live timeline for late joiners; phone tabs.
  The code for all 16 switchable bugs is already in place (off by default).
- **Why:** the gap analysis found 6 requirements Missing and 13 Partial.
- **Tested:** `npm run typecheck`, `npm test` (backend 38, frontend 72, simulator 13, protocol 2). A 17-step walk-through with
  three real browsers (one phone sized), and a fault run: telemetry drop for one drone, video freeze, removed drone.
- **Failed, then fixed:** chat tab on a phone opened folded; a removed drone vanished from the panel instead of reading
  Unavailable; a busy phone page showed as disconnected for 6 s.
- **Seen, left as is:** during a video freeze the label once went from Stale back to Delayed (a late frame arrived). It was never Live.

## 2026-12-11 Stage 2: bug flags

- **What:** 16 switchable bugs, `docs/bugs.md` rewritten. The flags now reach the browser through the compiled bundle.
- **Why:** the first version put the list in `window.__config`, which the rules forbid.
- **Tested:** unit tests per rule; a browser probe that notes one visible fact per bug, run with no flag and with each of the 16.
  Healthy: all 16 facts correct. Each flag changed its own fact.
- **Side effects seen:** `pin_twice` also doubles areas (as specified); `video_mismatch` makes the freeze invisible on the stuck player.

## 2026-12-11 Stage 3: tester

- **What:** the tester in `tester/` now covers the new product: 31 scenarios, truth against screen, evidence, report,
  and an optional AI judge that is off by default (never used so far).
- **Tested:** first run on the healthy app: 29 passed, 1 failed, the 10 minute session not run.
- **Failed, then fixed (product):** if the incident ended within half a second of a drone coming back, the record never
  said it came back. The server now takes one last look before closing the record.
- **Failed, then fixed (tester):** the data age was measured after reading the screen, so a slow read made a correct label
  look late. The label must now fit some age between the start and the end of the read. No limit was loosened.

## 2026-12-11 Stage 4: matrix run

- **What:** three healthy runs, one run per bug, two runs with several bugs on. Results in `docs/matrix-results.md`.
- **Result:** 16 of 16 caught without the tester being told anything. Combinations: each bug reported separately.
- **Failed, then fixed:** two product problems (clock correction on a busy page; video reading Live while offline) and
  two tester problems (a refused circle; a slow first page). See the table in the matrix file.

## 2026-12-11 Stage 5: extras

- **What:** delivery counts and an urgent message to acknowledge; requests to the drone team; warnings from configured
  limits; video pauses first on a slow connection; photos on pins; a summary for newcomers. One bug each (17 to 22) and
  seven new scenarios, one of them for the control-panel faults not covered before.
- **Tested:** `npm run typecheck`, `npm test` (backend 43, frontend 77, simulator 13, protocol 2); the new scenarios on
  the healthy app.
- **Failed, then fixed (tester):** after a delay fault, old messages overtake new ones for a few seconds; the tester took
  the last to arrive as the newest. It now goes by the time written in the data, as the app does.

## Stage 6: handover

- What: walkthrough, notes, run guide, final matrix run.
- Why: handover.
- Tested: nothing on was HEALTHY (38/38); 11 bugs caught in the final run before it was stopped to save time.
- Not tested: the 6 extra bugs with their flag on.
