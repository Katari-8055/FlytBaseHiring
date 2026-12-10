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
- Private messages (1C) take a `seq` that others do not receive, which would look like a gap to the 1D gap detector. Plan: send non-recipients an empty placeholder event with the same `seq`.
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
