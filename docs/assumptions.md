# Assumptions

The real requirements are in `docs/requirements.md` and win over everything here. These are our own choices for details they leave open. Choices that conflict with them are listed under "Overruled" until the fix step named there is done.

## Incidents and people

- Assumption: joining needs only a name, and duplicate names are allowed, because the PDF permits name-only join and ids tell people apart, change it in `backend/src/incidents/store.ts`.
- Assumption: the Start button also joins the starter, because they are responding to it, change it in `start` in `frontend/src/incident/incident.store.ts`.
- Assumption: the `incident_started` event has `actorId: null` and the creator's name, because the creator is not a participant yet, change it in `create()` in `backend/src/incidents/store.ts`.
- Assumption: several incidents can be active at once, because it is simple and keeps test runs separate, change it in `create()` in `backend/src/incidents/store.ts`.
- Assumption: titles are limited to 80 characters and names to 40, because the panel is narrow, change it in `backend/src/incidents/config.ts`.
- Assumption: every incident shows all simulator drones, because the kit has no way to assign drones, change it in `frontend/src/pages/CockpitPage.tsx`.
- Assumption: an ended incident rejects every action, including leave, and the screen offers Close instead, because the record must not change, change it in `activeRecord()` in `backend/src/incidents/store.ts`.
- Assumption: leaving ends your key; joining again from the same tab with the same name gives you your old identity and a new key, otherwise you are a new participant, because private messages must still be yours when you return, change it in `join()` in `backend/src/incidents/store.ts`.
- Assumption: the list of incidents refreshes every 2 s and a request fails after 10 s, because that is quick enough without new socket topics, change it in `frontend/src/incident/config.ts`.
- Assumption: refreshing a tab keeps you in the incident and a newly opened tab is a new person ("Duplicate tab" copies the session and is the same person), because the key lives in `sessionStorage`, change it in `frontend/src/incident/session.ts`.

## Drones and freshness

- Assumption: position and heartbeat share one "telemetry" freshness, and battery, attitude and flight status follow it, because they carry no time of their own, change it in `telemetryAge()` in `frontend/src/incident/droneView.ts`.
- Assumption: while disconnected, data shows as STALE or LOST and video as reconnecting, because nothing can be confirmed as current, change it in `frontend/src/incident/freshness.ts`.
- Assumption: a drone with no usable position is not drawn, because an old marker would look current, change it in `syncEntities()` in `frontend/src/components/CesiumMap.tsx`.
- Assumption: clicking a dock selects its drone, because a parked drone sits under the dock icon, change it in `droneForClick()` in `frontend/src/incident/droneView.ts`.
- Assumption: the simulator and backend share one clock, because they run on the same machine, change it in `frontend/src/incident/clock.ts`.
- Assumption: participants watch drones but do not fly them from the incident view, because the control panel already does that, change it in `frontend/src/pages/CockpitPage.tsx`.

## Pins and chat

- Assumption: a private message is seen only by its sender and recipients, because that is what private means, change it in `backend/src/incidents/visibility.ts`.
- Assumption: others see only that something happened (a `hidden` event with the same `seq` and time), because a missing number would look like lost data, change it in `eventFor()` in `backend/src/incidents/visibility.ts`.
- Assumption: message text is limited to 500 characters and pin notes to 80, and empty text is refused, because the record should stay small, change it in `INCIDENT_LIMITS` in `protocol/src/index.ts`.
- Assumption: pin categories are hazard, casualty, access and info, because a short fixed list is quick to pick in an emergency, change it in `PIN_CATEGORIES` in `protocol/src/index.ts`.
- Assumption: a message can be sent to someone who has just left, and they read it if they return, because failing the send would lose it, change it in `recipients()` in `backend/src/incidents/store.ts`.
- Assumption: a ticked recipient stays ticked if they leave, because a private message must never silently become public, change it in `frontend/src/components/ChatPanel.tsx`.
- Assumption: a drone tag is a free id that the server does not check, because the backend has no fixed drone list to check against, change it in `optionalDrone()` in `backend/src/incidents/store.ts`.
- Assumption: a failed pin is retried unchanged (Cancel to start again), because the server may already have it under that id, change it in `savePin` in `frontend/src/incident/incident.store.ts`.
- Assumption: unsent messages and an unfinished pin are lost on refresh, because they were never confirmed, change it in `frontend/src/incident/incident.store.ts`.
- Assumption: the chat starts folded on screens 1000 px or narrower, because it would cover the video and map buttons, change it in `frontend/src/incident/config.ts`.

## History and review

- Assumption: drone changes are recorded by the backend from what it actually delivered, checked every 0.5 s, so a drone already stale when an incident starts is recorded at once, change it in `noteDrones()` in `backend/src/incidents/store.ts`.
- Assumption: the snapshot sent on subscribe already carries the history, so a late joiner needs no second request, change it in `snapshot()` in `backend/src/incidents/store.ts`.
- Assumption: private messages you may not read do not appear in your timeline at all, because showing a placeholder would draw attention to them, change it in `timeline()` in `frontend/src/incident/review.ts`.
- Assumption: only pins and messages are resent automatically after a reconnect, and only if the network or server failed (not if the server refused them); Start, Join, Leave and End wait for another click, because repeating them unasked would surprise people, change it in `reconnected` in `frontend/src/incident/incident.store.ts`.
- Assumption: after 10 s without a connection the state reads "disconnected" (it keeps retrying), because "reconnecting" for minutes is misleading, change it in `frontend/src/incident/config.ts`.
- Assumption: a server restart loses every incident and the browser says "this incident no longer exists", because storage is in memory, change it in `backend/src/incidents/store.ts`.
- Assumption: review does not replay video, because recording it is out of scope, change it in `frontend/src/components/ReviewPanel.tsx`.

## Overruled by the requirements (still how the app behaves today)

- (F2) Assumption: any current participant can end an incident, because there are no roles, change it in `end()` in `backend/src/incidents/store.ts`.
- (F2) Assumption: closing a tab does not remove you from the participant list, because only Leave creates a "left" event, change it in `backend/src/incidents/store.ts`.
- (F2) Assumption: anyone can review an incident's public record; private messages need a key this tab held (also after you left, once it has ended), because there are no accounts, change it in `viewerFor()` in `backend/src/incidents/store.ts`.
- (F3) Assumption: a person's location (not built yet) would come from the browser's geolocation and be optional, because the PDF allows mocked locations, change it in `frontend/src/incident/session.ts`.
- (F1) Assumption: LIVE is 3 s or less, STALE up to 10 s, LOST after that, because healthy updates arrive every 0.5 to 1 s, change it in `frontend/src/incident/freshness.config.ts`.
- (F1) Assumption: video is frozen after 2 s without a new frame and lost after 10 s, because a frozen picture must not look live (a 3 fps stutter still counts as live), change it in `frontend/src/incident/freshness.config.ts`.
- (F1) Assumption: new fields inside known attributes appear automatically; a brand new attribute must be added to `DRONE_ATTRIBUTES` to be subscribed, because the socket has no wildcard (the PDF mentions FR-3.3), change it in `protocol/src/index.ts`.
- (F4) Assumption: "sharing and pointing at places" means pins and messages, optionally tagged with a drone, because no screen or file sharing is described to us, change it in `backend/src/incidents/store.ts`.
- (F4 (areas only)) Assumption: pins and messages cannot be edited or removed, because the record should stay honest and no remove action was asked for, change it in `backend/src/incidents/router.ts`.
- (F6) Assumption: the history holds incident events and drone freshness changes, not drone positions, because the timeline asked for transitions and there is no movement replay, change it in `backend/src/incidents/watcher.ts`.
- (F7) Assumption: the target is desktop Chrome, with a simple stacked layout on narrow screens, because the real device requirements are unknown, change it in `frontend/src/styles.css`.
