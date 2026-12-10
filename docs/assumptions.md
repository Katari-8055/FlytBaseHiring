# Assumptions

The product requirements document could not be opened. These are our own choices, made from the assignment PDF and the starter kit. Files marked "planned" do not exist yet.

## Incidents and people

- Assumption: joining needs only a name, and duplicate names are allowed, because the PDF permits name-only join and ids tell people apart, change it in `backend/src/incidents/store.ts`.
- Assumption: the Start button also joins the starter, because they are responding to it, change it in `start` in `frontend/src/incident/incident.store.ts`.
- Assumption: the `incident_started` event has `actorId: null` and the creator's name, because the creator is not a participant yet, change it in `create()` in `backend/src/incidents/store.ts`.
- Assumption: several incidents can be active at once, because it is simple and keeps test runs separate, change it in `create()` in `backend/src/incidents/store.ts`.
- Assumption: titles are limited to 80 characters and names to 40, because the panel is narrow, change it in `backend/src/incidents/config.ts`.
- Assumption: every incident shows all simulator drones, because the kit has no way to assign drones, change it in `frontend/src/pages/CockpitPage.tsx`.
- Assumption: any current participant can end an incident, because there are no roles, change it in `end()` in `backend/src/incidents/store.ts`.
- Assumption: an ended incident rejects every action, including leave, and the screen offers Close instead, because the record must not change, change it in `activeRecord()` in `backend/src/incidents/store.ts`.
- Assumption: leaving ends your key; joining again from the same tab with the same name gives you your old identity and a new key, otherwise you are a new participant, because private messages must still be yours when you return, change it in `join()` in `backend/src/incidents/store.ts`.
- Assumption: closing a tab does not remove you from the participant list, because only Leave creates a "left" event, change it in `backend/src/incidents/store.ts`.
- Assumption: the list of incidents refreshes every 2 s and a request fails after 10 s, because that is quick enough without new socket topics, change it in `frontend/src/incident/config.ts`.
- Assumption: a person's location (not built yet) would come from the browser's geolocation and be optional, because the PDF allows mocked locations, change it in `frontend/src/incident/session.ts`.
- Assumption: refreshing a tab keeps you in the incident and a newly opened tab is a new person ("Duplicate tab" copies the session and is the same person), because the key lives in `sessionStorage`, change it in `frontend/src/incident/session.ts`.

## Drones and freshness

- Assumption: LIVE is 3 s or less, STALE up to 10 s, LOST after that, because healthy updates arrive every 0.5 to 1 s, change it in `frontend/src/incident/freshness.config.ts`.
- Assumption: video is frozen after 2 s without a new frame and lost after 10 s, because a frozen picture must not look live (a 3 fps stutter still counts as live), change it in `frontend/src/incident/freshness.config.ts`.
- Assumption: position and heartbeat share one "telemetry" freshness, and battery, attitude and flight status follow it, because they carry no time of their own, change it in `telemetryAge()` in `frontend/src/incident/droneView.ts`.
- Assumption: while disconnected, data shows as STALE or LOST and video as reconnecting, because nothing can be confirmed as current, change it in `frontend/src/incident/freshness.ts`.
- Assumption: new fields inside known attributes appear automatically; a brand new attribute must be added to `DRONE_ATTRIBUTES` to be subscribed, because the socket has no wildcard (the PDF mentions FR-3.3), change it in `protocol/src/index.ts`.
- Assumption: a drone with no usable position is not drawn, because an old marker would look current, change it in `syncEntities()` in `frontend/src/components/CesiumMap.tsx`.
- Assumption: clicking a dock selects its drone, because a parked drone sits under the dock icon, change it in `droneForClick()` in `frontend/src/incident/droneView.ts`.
- Assumption: the simulator and backend share one clock, because they run on the same machine, change it in `frontend/src/incident/clock.ts`.
- Assumption: participants watch drones but do not fly them from the incident view, because the control panel already does that, change it in `frontend/src/pages/CockpitPage.tsx`.

## Pins and chat

- Assumption: "sharing and pointing at places" means pins and messages, optionally tagged with a drone, because no screen or file sharing is described to us, change it in `backend/src/incidents/store.ts`.
- Assumption: pins and messages cannot be edited or removed, because the record should stay honest and no remove action was asked for, change it in `backend/src/incidents/router.ts`.
- Assumption: a private message is seen only by its sender and recipients, because that is what private means, change it in `backend/src/incidents/visibility.ts`.
- Assumption: others see only that something happened (a `hidden` event with the same `seq` and time), because a missing number would look like lost data, change it in `eventFor()` in `backend/src/incidents/visibility.ts`.
- Assumption: message text is limited to 500 characters and pin notes to 80, and empty text is refused, because the record should stay small, change it in `INCIDENT_LIMITS` in `protocol/src/index.ts`.
- Assumption: pin categories are hazard, casualty, access and info, because a short fixed list is quick to pick in an emergency, change it in `PIN_CATEGORIES` in `protocol/src/index.ts`.
- Assumption: a message can be sent to someone who has just left, and they read it if they return, because failing the send would lose it, change it in `recipients()` in `backend/src/incidents/store.ts`.
- Assumption: a ticked recipient stays ticked if they leave, because a private message must never silently become public, change it in `frontend/src/components/ChatPanel.tsx`.
- Assumption: a drone tag is a free id that the server does not check, because the backend has no fixed drone list to check against, change it in `optionalDrone()` in `backend/src/incidents/store.ts`.
- Assumption: a failed pin is retried unchanged (Cancel to start again), because the server may already have it under that id, change it in `savePin` in `frontend/src/incident/incident.store.ts`.
- Assumption: unsent messages and an unfinished pin are lost on refresh, because they were never confirmed, change it in `frontend/src/incident/incident.store.ts`.
- Assumption: the chat starts folded on screens 800 px or narrower, because it would cover the map, change it in `frontend/src/incident/config.ts`.

## History and review

- Assumption: drone positions are recorded once per second while an incident is active, because that is enough to replay movement, change it in `backend/src/incidents/config.ts` (planned).
- Assumption: the record holds what the backend actually delivered, so dropped telemetry shows as a gap, because it should match what people could see, change it in `backend/src/incidents/recorder.ts` (planned).
- Assumption: review does not replay video, because the clip loops and recording it is out of scope, change it in `frontend/src/pages/ReviewPage.tsx` (planned).
- Assumption: anyone can review a closed incident's public record, and private messages need that participant's key, because there are no accounts, change it in `backend/src/incidents/router.ts` (planned).
- Assumption: all data is lost when the backend restarts, because the starter is in-memory and a database is not allowed, change it in `backend/src/incidents/store.ts` (planned).

## Devices

- Assumption: the target is desktop Chrome, with a simple stacked layout on narrow screens, because the real device requirements are unknown, change it in `frontend/src/styles.css`.
