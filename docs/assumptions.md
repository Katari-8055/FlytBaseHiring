# Assumptions

The requirements in `docs/requirements.md` win over everything here. These are our own choices for details they leave open.

## Access and roles

- Assumption: only the "incident owner" role needs proof (the owner key); the other roles are self-declared, because there are no accounts, change it in `join()` in `backend/src/incidents/store.ts`.
- Assumption: the person who starts an incident joins it as owner, and can come back as owner from the same tab, because that tab holds the owner key, change it in `start` in `frontend/src/incident/incident.store.ts`.
- Assumption: there is no list of incidents; you get in only by invite link (or as the starter), because a list would let outsiders see incidents, change it in `backend/src/incidents/router.ts`.
- Assumption: an invited person sees only the incident view; the control panel link is hidden and `/` sends them back, because the link is for this incident only, change it in `frontend/src/App.tsx`. The starter kit has no login, so drone telemetry, video and the control panel are still open to anyone who can reach the server.
- Assumption: when the incident ends, every invite link and participant key stops working. The record can be read only with the owner key or a review token the owner creates, because live access must end but the owner needs the record (6.8), change it in `viewer()` and `review()` in `backend/src/incidents/store.ts`.
- Assumption: private messages are part of the closed record, and the chat says so while you type one, because the record must be complete (FR-5.2), change it in `backend/src/incidents/visibility.ts`.
- Assumption: a "reviewer" in a live incident has the same rights as other participants, because the requirements do not limit them, change it in `backend/src/incidents/store.ts`.
- Assumption: a wrong invite token and a wrong key get the same plain "not found", because the answer must reveal nothing, change it in `backend/src/incidents/router.ts`.

## Incidents and people

- Assumption: joining needs only a name and a role, and duplicate names are allowed, because ids tell people apart, change it in `join()` in `backend/src/incidents/store.ts`.
- Assumption: several incidents can be active at once, because it is simple and keeps test runs separate, change it in `create()` in `backend/src/incidents/store.ts`.
- Assumption: titles are limited to 80 characters, names to 40, pin notes to 80 and messages to 500, because the panel is narrow and the record should stay small, change it in `INCIDENT_LIMITS` in `protocol/src/index.ts`.
- Assumption: every incident shows all simulator drones, because the kit has no way to assign drones, change it in `frontend/src/pages/CockpitPage.tsx`.
- Assumption: leaving ends your key; joining again from the same tab with the same name gives you your old identity and a new key, because private messages must still be yours when you return, change it in `join()` in `backend/src/incidents/store.ts`.
- Assumption: refreshing a tab keeps you in the incident and a newly opened tab is a new person, because the key lives in `sessionStorage`, change it in `frontend/src/incident/session.ts`.
- Assumption: "disconnected" means the server has had no live connection from you for 2 s (and a dead phone is noticed within about 12 s), because a page reload should not flash as a loss, change it in `backend/src/incidents/config.ts` and `backend/src/socket/server.ts`.
- Assumption: any participant can set or move the incident location, because whoever is closest knows best, change it in `setIncidentLocation()` in `backend/src/incidents/store.ts`.

## Location

- Assumption: the browser's geolocation is sent every 2 s; if the browser never gives a position, a simulated walk is used and labelled "(simulated)", because the requirements allow simulated locations, change it in `frontend/src/incident/useShareLocation.ts`.
- Assumption: if a real position was seen once and then stops, nothing is invented and the location goes Delayed, Stale, Disconnected, because a made-up position would look true, change it in `frontend/src/incident/useShareLocation.ts`.
- Assumption: a location is written into the record when someone has moved 10 m (at most every 3 s), because every 2 s would drown the record, change it in `backend/src/incidents/config.ts`.

## Freshness

- Assumption: the limits are: drone Live up to 3 s, Delayed to 6 s, Stale to 15 s; video 2 / 5 / 15 s; people 5 / 10 / 20 s; older than "Stale" reads Disconnected, because healthy updates arrive every 0.5 to 2 s, change it in `protocol/src/freshness-config.ts`.
- Assumption: when your own connection is down, everything reads Disconnected, because nothing can be confirmed as current, change it in `frontend/src/incident/freshness.ts`.
- Assumption: position and telemetry have their own freshness; battery, attitude and flight status follow telemetry, because they carry no time of their own, change it in `frontend/src/incident/droneView.ts`.
- Assumption: a removed drone stays selected and reads Unavailable, because jumping to another drone would be misleading, change it in `setDevices()` in `frontend/src/store/telemetry.store.ts`.
- Assumption: a drone with no usable position is not drawn, because an old marker would look current, change it in `frontend/src/components/CesiumMap.tsx`.
- Assumption: clicking a dock selects its drone, because a parked drone sits under the dock icon, change it in `droneForClick()` in `frontend/src/incident/droneView.ts`.
- Assumption: the simulator and backend share one clock, because they run on the same machine, change it in `frontend/src/incident/clock.ts`.
- Assumption: participants watch drones but do not fly them from the incident view, because the control panel already does that, change it in `frontend/src/pages/CockpitPage.tsx`.

## Pins, areas and chat

- Assumption: "sharing and pointing at places" means pins, areas and messages, optionally tied to a drone, because that covers the moments in 6.2, change it in `backend/src/incidents/store.ts`.
- Assumption: any participant can replace an area; the old one stays, marked "replaced", because the situation changes and anyone may see it first, change it in `addArea()` in `backend/src/incidents/store.ts`.
- Assumption: pins and messages cannot be edited or deleted, because the record should stay honest, change it in `backend/src/incidents/router.ts`.
- Assumption: pin categories are hazard, casualty, access and info, because a short fixed list is quick to pick, change it in `PIN_CATEGORIES` in `protocol/src/index.ts`.
- Assumption: a private message is seen only by its sender and recipients; others get a `hidden` event with the same `seq`, because a missing number would look like lost data, change it in `backend/src/incidents/visibility.ts`.
- Assumption: a message can be sent to someone who has just left, and they read it if they return, because failing the send would lose it, change it in `backend/src/incidents/store.ts`.
- Assumption: a ticked recipient stays ticked if they leave, because a private message must never silently become public, change it in `frontend/src/components/ChatPanel.tsx`.
- Assumption: a failed pin or area is retried unchanged (Cancel to start again), because the server may already have it under that id, change it in `saveDraft` in `frontend/src/incident/incident.store.ts`.
- Assumption: unsent messages and an unfinished pin are lost on refresh, because they were never confirmed, change it in `frontend/src/incident/incident.store.ts`.
- Assumption: the chat starts folded on screens 1000 px or narrower, except phones where it has its own tab, because it would cover the video and map buttons, change it in `frontend/src/incident/config.ts`.

## History and review

- Assumption: drone changes are recorded by the backend from what it actually delivered, checked every 0.5 s, because the record must not depend on anyone watching, change it in `backend/src/incidents/watcher.ts`.
- Assumption: the record holds drone freshness, flight changes, warnings and simulator actions, but not every drone position, because movement replay was not asked for, change it in `backend/src/incidents/watcher.ts`.
- Assumption: the live "What has happened so far" list leaves out location moves (they are on the map); the closed record keeps them, change it in `frontend/src/components/Timeline.tsx`.
- Assumption: only pins, areas and messages are resent automatically after a reconnect, and only if the network or server failed, because repeating Start, Join, Leave or End unasked would surprise people, change it in `reconnected` in `frontend/src/incident/incident.store.ts`.
- Assumption: after 10 s without a connection the state reads "disconnected" while it keeps retrying, because "reconnecting" for minutes is misleading, change it in `frontend/src/incident/config.ts`.
- Assumption: a server restart loses every incident, because storage is in memory, change it in `backend/src/incidents/store.ts`.
- Assumption: review does not replay video, because recording it is out of scope, change it in `frontend/src/components/ReviewPanel.tsx`.

## Extras

- Assumption: "delivered" means the recipient's device has confirmed it has the message, not that a person read it, because only an urgent message asks the person to press "Got it", change it in `frontend/src/incident/useReceipts.ts`.
- Assumption: for a message to everyone, "everyone" means the people in the incident now, because that is who the sender can reach, change it in `frontend/src/incident/delivery.ts`.
- Assumption: delivery confirmations are not written into the record, only acknowledgements of urgent messages, because one entry per reader per message would bury the history, change it in `receipt()` in `backend/src/incidents/store.ts`.
- Assumption: a request to the drone team needs a drone or a place, and only a drone operator or the owner can answer it, because that is who can act, change it in `addRequest()` and `updateRequest()` in `backend/src/incidents/store.ts`.
- Assumption: warnings are raised below 30 % and 15 % battery, because the requirements give no limits, change it in `WARNING_RULES` in `protocol/src/index.ts`.
- Assumption: a connection is "slow" after three round trips over 2.5 s in a row, and then video pauses unless the person insists, because video is the heaviest thing and the least essential, change it in `frontend/src/incident/network.ts`.
- Assumption: a shared photo is shrunk to 480 px and sent with the pin, because it must get through a poor connection and the store is in memory, change it in `frontend/src/incident/photo.ts`.
- Assumption: the newcomer summary starts folded to one line, because it must not push the people list off a phone screen, change it in `frontend/src/components/Summary.tsx`.

