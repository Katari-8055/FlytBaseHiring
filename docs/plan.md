# Phase 0 plan: Live Incident Response

Working notes for the build. Not the design document. Guesses are listed in [assumptions.md](assumptions.md), agreed choices in [decisions.md](decisions.md).

## a) The existing system

- The **simulator** moves drones and docks every 500 ms and pushes telemetry to the backend.
- The **backend** keeps the last value of each topic and forwards it to every browser subscribed to that topic. It also proxies control commands to the simulator and tells the video server which clip to stream.
- The **browser** only displays. It subscribes to topics, keeps the latest values in a Zustand store, and draws the map, panels and video from that store.
- Nothing is saved. A restart wipes everything. There is no login.

```
 Control panel / scripts
        |  HTTP /api/control/*
        v
 +------------------+   socket.io /sim (telemetry)   +------------------+
 | Backend :4000    |<-------------------------------| Simulator :4100  |
 | Express          |------------------------------->| deterministic    |
 | socket.io        |   HTTP (takeoff, land, add)    +------------------+
 | retained values  |
 | fault injection  |------ MediaMTX API ----------->+------------------+
 +------------------+                                | Video :8889      |
        |  socket.io: Subscribe {topic}              | MediaMTX, ffmpeg |
        v                                            +------------------+
 +------------------+            WebRTC (WHEP)               |
 | Cockpit :4010    |<---------------------------------------+
 | React, Zustand,  |
 | Cesium           |
 +------------------+
```

## b) What exists and what we reuse

**HTTP** (all under `/api`): `GET /health`, `GET /devices`, `GET /control/state`, `POST /control/sim`, `POST /control/command`, `POST /control/drones`, `DELETE /control/drones/:id`, `POST /control/video`, `GET|POST|DELETE /control/fault`, `DELETE /control/fault/:kind`.

**Socket:** client sends `Subscribe {topic}`, `Unsubscribe {topic}`, `command`. Server emits each payload on an event named after the topic. Topics: `devices` and `{org}/{deviceId}/telemetry/{attribute}`. Attributes: heartbeat, global_position, attitude, battery, flight_status, alerts, video, dock. `alerts` is not retained.

**Faults:** socket-kick, socket-refuse, socket-delay, socket-drop, sim-offline, video-freeze, video-stutter, video-degrade, video-flicker.

**Reused as is:** telemetry subscriptions, telemetry store, Cesium map, video tile and WHEP reconnect, reconnect logic, fault API.

**Things in the starter that matter to us:**

1. The server replays the last value on subscribe, so an old value can look new. Freshness must use the timestamp inside the payload, not the arrival time.
2. Only `global_position` and `heartbeat` carry a timestamp.
3. `socket-delay` adds random jitter, so telemetry can arrive out of order. The store does not check.
4. The track line is built in the browser, so a late joiner sees no past trail.
5. Anyone can subscribe to any topic.
6. `publish()` applies faults and retains values, so incident events must not go through it.
7. The video label says `live` as soon as the track arrives, before any frame has played.

## c) Data model (types go in `protocol/src/index.ts`)

| Type | Fields |
|---|---|
| Incident | id, title, status (`active` or `ended`), startedAt, startedBy, endedAt?, endedBy? |
| Participant | id, name, joinedAt, leftAt?, presence (`connected`, `disconnected`, `left`), location? {latitude, longitude, at} |
| Pin | id, latitude, longitude, label, deviceId?, createdBy, createdByName, createdAt |
| ChatMessage | id, text, to (participant ids; empty means everyone), deviceId?, fromId, fromName, at |
| IncidentEvent | id, seq, type, actorId, actorName, at, payload |
| TrackSample | deviceId, at, latitude, longitude, elevation, height |

The secret key is stored only in the backend map and the owner's `sessionStorage`. It is not a field of `Participant`.

Event types: `incident.started`, `incident.ended`, `participant.joined`, `participant.left`, `participant.presence`, `participant.location`, `pin.added`, `pin.removed`, `chat.sent`, `drone.status` (flight status changed), `drone.alert`.

**DroneView** (derived in the browser, never stored): deviceId, name, flightStatus, position, speed, heading, battery, video state, freshness, ageMs, extra (fields we do not know about). One function, `buildDroneView()`, builds it.

## d) How incident state reaches browsers

Topic per participant: `{org}/incident/{incidentId}/participant/{participantId}`.

1. Browser joins over HTTP and gets `participant` and `key`.
2. Browser sends `Subscribe {topic, key}`.
3. Server checks the key. Wrong or missing: it sends `{kind:'refused'}` and does not join the socket to the room.
4. Right: the server joins the room and sends `{kind:'snapshot', snapshot}` **on the same socket**. The snapshot holds the incident, participants, pins, visible messages, visible events and `lastSeq`.
5. After that the server sends `{kind:'event', event}` for each new event this participant may see.
6. The browser ignores events with `seq <= lastSeq` and drops repeated ids.

Why the snapshot goes over the socket: snapshot and events travel on one ordered connection, so nothing can slip between them. After a reconnect the client resubscribes (already built), gets a fresh snapshot, and has caught up. A late joiner uses the same path.

- Actions go over HTTP. The screen changes only when the event comes back, so it never shows success too early.
- `seq` counts per incident. A participant sees gaps where others had private messages, so gaps are not treated as errors.
- One function, `canSee(event, participantId)`, does all privacy filtering (live, snapshot and review).
- Telemetry stays on the existing topics, unchanged.

## e) HTTP routes to add

Participant routes send the key in the `x-participant-key` header. `requestId` is the idempotency key: a retry returns the same result.

| Method and path | Body | Response |
|---|---|---|
| `GET /api/incidents` | | `{ incidents }` |
| `POST /api/incidents` | `{ title, name, requestId, location? }` | `{ incident, participant, key }` |
| `POST /api/incidents/:id/join` | `{ name, requestId, location? }` | `{ participant, key }` |
| `POST /api/incidents/:id/leave` | | `{ ok }` |
| `POST /api/incidents/:id/end` | | `{ incident }` |
| `POST /api/incidents/:id/location` | `{ latitude, longitude }` | `{ participant }` |
| `GET /api/incidents/:id` | | snapshot (private items only with a key) |
| `GET /api/incidents/:id/record` | | `{ incident, participants, events, track }` |
| `POST /api/incidents/:id/pins` | `{ latitude, longitude, label, deviceId?, requestId }` | `{ pin }` |
| `DELETE /api/incidents/:id/pins/:pinId` | | `{ ok }` |
| `POST /api/incidents/:id/messages` | `{ text, to?, deviceId?, requestId }` | `{ message }` |

Errors are `{ error }` with 400 (bad input), 401 (bad key), 404 (unknown), 409 (incident ended).

## f) Freshness

One file: `frontend/src/incident/freshness.config.ts`.

| State | Age of the data |
|---|---|
| LIVE | 3 s or less |
| STALE | more than 3 s, up to 10 s |
| LOST | more than 10 s, or never received |

- Normal rates are 2 Hz position and 1 Hz heartbeat, so healthy age stays near 1 s.
- Drone badge = the worse of position age and heartbeat age.
- Age = server-corrected now minus the timestamp inside the payload. The snapshot carries `serverTime` to correct the browser clock.
- A 1 s timer re-evaluates, so a silent drone changes state without any message.
- Values stay visible when STALE or LOST, greyed, with "last seen N s ago". The map marker is greyed too.
- The store drops a position or heartbeat older than the one it already has.
- Video has its own state from frame progress: LIVE only while frames advance.

## g) Files per step

**1A: incidents, join, shared state**
- `protocol/src/index.ts` (types, `participantTopic()`, `SubscribeMessage`)
- new `backend/src/incidents/{config,store,router}.ts`
- `backend/src/app.ts` (mount), `backend/src/socket/server.ts` (key check, private emit, presence)
- new `backend/tests/incidents.test.ts` (includes wrong and missing key refused)
- `frontend/src/socket/socket-client.ts` (optional key per topic) and its test
- `frontend/src/api/client.ts` (key header), `App.tsx` (routes), `testids.ts`, `styles.css`
- new `frontend/src/incident/{incident.store,session}.ts` and tests
- new `frontend/src/pages/{LobbyPage,IncidentPage}.tsx`, `components/ParticipantList.tsx`

**1B: drone view and freshness**
- new `frontend/src/incident/{freshness.config,freshness,droneView}.ts` and tests, `components/DronePanel.tsx`, `components/MapMirror.tsx`
- `store/telemetry.store.ts` (drop older data), `CesiumMap.tsx` (grey stale markers), `VideoTile.tsx` (frame-based state)
- `protocol`, `backend/src/control/faults.ts`, `socket/server.ts`, `dashboard.html`, `docs/reference.md` (`socket-drop` with `deviceId`)

**1C: pins, chat, people on the map**
- `incidents/{store,router}.ts`, new `components/{ChatPanel,PinList}.tsx`, `CesiumMap.tsx` (pins, people, click to place a pin)

**1D: history, late join, review, recovery**
- new `backend/src/incidents/recorder.ts` (1 Hz track, flight status, alerts), `app.ts`
- new `pages/ReviewPage.tsx`, `components/{Timeline,ConnectionBanner}.tsx`
- Review feeds recorded samples into the telemetry store, so the same map draws them

The incident page reuses the Cockpit layout and components. `/` keeps working as today and gains a link to incidents.

## h) Testability

The tester reads what a user could see, plus these stable hooks. No secrets in any of them.

| Element | `data-testid` | `data-*` |
|---|---|---|
| Incident page root | `incident-root` | incident-id, incident-status, participant-id, last-seq, sync (`loading`, `live`, `refused`) |
| Lobby | `incident-list`, `incident-row`, `start-title`, `start-name`, `start-submit`, `join-name`, `join-submit` | incident-id, status |
| Participants | `participant-row` | participant-id, presence, lat, lon |
| Drone list and panel | `device-row-{id}` (exists), `drone-panel` | device-id, freshness, age-ms, flight-status, lat, lon, battery |
| Video | `video-player`, `video-state` (exist) | device-id, video-freshness, frame-time |
| Map | `map-entity` (hidden mirror) | entity-id, kind (`drone`, `dock`, `pin`, `person`), lat, lon, screen-x, screen-y, freshness |
| Pins | `pin-row` | pin-id, author-id, lat, lon |
| Chat | `chat-message`, `chat-input`, `chat-send`, `chat-to`, `chat-tag` | message-id, from-id, private, device-id |
| History | `timeline-event` | event-id, seq, type, actor-id, at |

- The map mirror is read back from the real Cesium entities, not from the store. If the map draws a drone in the wrong place, the mirror shows it.
- The tester checks screen against truth from `/api/control/state` and the incident record.
- The tester keeps its own copy of the expected thresholds. It does not import product config, or a bug there would go unnoticed.
- Each scenario starts its own incident, so scenarios do not disturb each other.
- Bug switches (later) must not be visible in the page, the API or the logs the tester reads.

## i) Biggest risks

1. **Requirements are missing.** The PDF refers to sections 6 to 9 and FR-3.x that we cannot read. Our states and rules are guesses, recorded in `assumptions.md`.
2. **Time.** The window is 2 days from receipt. The testing system is the main thing being judged, so the product must stay small.
3. **Cesium and video in a headless browser.** WebGL may be slow, and Playwright's own Chromium may not decode H.264. Check on day 1; use installed Chrome if needed.
4. **False alarms.** Timing checks need tolerances and retries, or a healthy run reports faults.
5. **Privacy leak** through snapshot, review or events. One `canSee()` and tests.
6. **Backend restarts** wipe incidents (also on every code save under `docker compose watch`). The client must show "incident not found" and not hang.

## j) Two days

If the 2-day clock started on 9 Dec, only about a day is left. Check the email, then cut from the bottom of the list.

| When | Work |
|---|---|
| Day 1, first half | 1A, run in two browsers |
| Day 1, second half | 1B, then a 30 min spike: Playwright with map and video |
| Day 1, evening | 1C |
| Day 2, morning | 1D (smallest version) |
| Day 2, midday | `tester/`: join, sync, freshness, map, video, chat privacy, reconnect |
| Day 2, afternoon | 5 to 6 switchable bugs, healthy run repeated 3 times |
| Day 2, evening | Design document and video (yours), submit |

Cut order if late: responsive polish, participant location updates, pin delete, review time slider (keep the event list), extra fault scenarios. Never cut: healthy run, bug detection, design document, video.
