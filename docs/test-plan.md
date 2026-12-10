# Testing system plan (T1, no code yet)

The tester lives in `tester/`, runs against the RUNNING app, and reports mismatches between what is true
and what the screen shows.

## Where truth comes from

| Name below | What it is |
|---|---|
| **ledger** | The tester's own list of what it did and what the server confirmed. It knows who each private message was for. |
| **observer** | A participant the tester joins by API, with its own socket on its private topic. |
| **feed** | The tester's socket subscribed to the same telemetry topics as the browser. |
| **API** | Incidents API, `/api/health`, `/api/devices`, control API. |

The ledger matters most for "is something missing": the API and the screen can be wrong in the same way.

**Screen** = Playwright reading `data-testid` / `data-*`, element rectangles, video frame samples, and the
requests the page makes.

Layers: **1** hard check, no AI. **2** inject a fault, check the screen and the recovery. **3** optional AI judge.

## Scenarios

### Level 1

| Id | User intent: pass rule | Truth | Screen | Layer |
|---|---|---|---|---|
| L1-01 | Join: I appear exactly once, to me and to others | observer, API | participant rows | 1 |
| L1-02 | Two quick real clicks on Join (150 ms apart) add me once | observer, API | participant rows, button state | 1 |
| L1-03 | Leave and rejoin: gone after leaving, present once after return | ledger, API | participant rows | 1 |
| L1-04 | Phone, tablet, desktop (390, 820, 1440 px): key controls visible, clickable, not covered | none (rule) | rectangles, hit test at each control | 1, 3 |
| L1-05 | A pin or message is not shown as done before the server answers; a refused or lost one reads as failed | ledger (request held or blocked) | pin list, map pins, chat, pending states | 2 |
| L1-06 | Slow or unreachable server and starting video show loading or error, never a blank or false success | injected delay | state attributes, error text present | 2 |
| L1-07 | Buttons and fields have names, are reachable by Tab, work with Enter or Space | none (rule) | accessibility tree, focus order | 1 |
| L1-08 | Full journey: start, join, select drone, pin, chat, leave, review | ledger, API | every step above | 1 |

### Level 2

| Id | User intent: pass rule | Truth | Screen | Layer |
|---|---|---|---|---|
| L2-01 | Select each drone: name, id, dock, numbers, position and video all belong to it | feed, devices | panel, video tile, video requests | 1 |
| L2-02 | Ten quick switches: everything ends on the last drone | feed | same as L2-01 | 1 |
| L2-03 | Map marker within tolerance of the drone's reported position (parked and flying) | feed | map entity lat/lon | 1 |
| L2-04 | A new telemetry field appears | injected | "all telemetry" list | 2 |
| L2-05 | A missing field shows as unknown; no crash, no page error | injected | panel, console errors | 2 |
| L2-06 | Video frames keep changing; selecting another drone changes the picture and the stream | feed (stream URL) | frame samples, video requests | 1, 3 |
| L2-07 | An older telemetry message never replaces a newer one | injected | position and timestamp | 2 |
| L2-08 | Data older than 3 s is never labelled LIVE; older than 10 s is LOST (all drones, all places) | feed (data age) | list, panel and map badges | 1 |

### Level 3

| Id | User intent: pass rule | Truth | Screen | Layer |
|---|---|---|---|---|
| L3-01 | Three users see the same pins and messages, each exactly once, within 5 s | ledger, observer | counts by id and by content in all three | 1 |
| L3-02 | A private message reaches only the sender and the chosen people | ledger | other screens, observer socket, other people's history | 1 |
| L3-03 | A late joiner sees the same public history as the others, no gaps or repeats | ledger, API | pins, chat, participants | 1 |
| L3-04 | Sockets drop for a few seconds mid-activity: nothing lost, doubled or reordered | ledger, event seq | all three screens before and after | 2 |
| L3-05 | One drone goes silent: only it turns STALE then LOST in time, recovers, and the record says so | feed, API | badges, review timeline | 2 |
| L3-06 | A frozen video is never labelled live; it recovers | control API (fault on) | frame samples, video badge | 2, 3 |
| L3-07 | After the end nothing is accepted, also from someone whose screen has not heard yet | API | that user's screen, record | 2 |
| L3-08 | The closed record holds everything that was done, in seq order, with the right person | ledger | review timeline | 1 |
| L3-09 | Someone who is not a participant (no key, wrong key, left) cannot post or listen | API, socket | none | 1 |
| L3-10 | 10-minute session: page size, memory and message rate stay level | feed | node count, JS heap, socket frames | 1 |

"Reordered" means against the server's `seq`, not against the order of clicking: two sends with no gap may
be accepted either way round.

## Folder layout

```
tester/
  package.json          Playwright + socket.io-client only
  run-matrix.mjs        (T3) restarts the stack per run; tells the tester nothing
  src/
    main.ts             npm run qa: readiness -> scenarios -> report -> exit code
    config.ts           URLs, time limits, tolerances, drone limits (from docs/assumptions.md)
    harness/            reset, readiness, waitFor
    users/              Ravi, Priya, Chief contexts; offline, delay, block
    truth/              feed, observer, ledger, API readers, publisher for injected telemetry
    screen/             DOM readers (the only place that knows test ids)
    scenarios/          one file per level + registry
    checks/             level1.ts, level2.ts, level3.ts: pure comparisons, truth in, findings out
    faults/             control API wrappers
    judge/              optional AI judge (off)
    evidence/           screenshots, traces, console, network, API and socket logs, repro steps
    report/             report.json, report.html
```

## Hard areas

**Map.** A 3D canvas has no DOM per marker. The app keeps a hidden list with each marker's lat, lon and screen
point. Compare lat and lon with the feed (tolerance: 5 m parked; when flying, any position the feed sent in the
last 2 s). Use the screen point to click it and check the right drone is selected.

**Video.** Sample the picture into a small grid several times. Changing samples = moving. The clips differ per
drone, so compare the signature before and after switching, and watch which stream URL the page requests.
Never judge by the badge alone. Uses installed Chrome, because it can decode the stream's codec.

**Live data.** Never compare exact text with a value that changes twice a second. Compare against the short
window of values the feed received. Every wait is a condition with a timeout. Time limits get a margin of
about 1.5 s for the 0.5 s screen tick.

**Multi-user.** Three isolated browser contexts plus the observer. Each action waits until every expected
screen has it, or the budget runs out, then counts (so a second copy arriving late is still caught).

**Network.** Server faults through the control API (kick, refuse, drop, freeze). One-user problems through
Playwright (offline, delayed or blocked requests).

**Injected telemetry (L2-04, 05, 07).** The control API cannot do this. The tester pauses the simulator and
publishes on the simulator's socket namespace with the shared secret from `.env`.

**Clean start.** There is no API to delete incidents (restart only). Each scenario gets a new, uniquely named
incident, resets the simulator, clears faults, and ends its incident afterwards.

**Verdicts.** PASSED, FAILED or INCONCLUSIVE. Each non-pass is classed as product bug, environment failure,
test-infrastructure failure or inconclusive. A failure is run again, up to 3 times: if it fails every time it
is a product bug; if it passes sometimes it is marked flaky and stays visible. HEALTHY only when every
required check passed.

## Rules the tester keeps

- It imports nothing from `backend/`, `frontend/`, `protocol/` or `docs/`. The few constants it needs
  (topic names, header name, limits) are copied into `tester/src/config.ts`.
- It never requests the frontend's script or config files itself.

## Not covered

- Showing where other people are: not built in the product.
- Placing a pin without a pointer: the map has no keyboard way. Reported as a known limitation, not a pass.
- Devices other than desktop Chrome at different window widths.
