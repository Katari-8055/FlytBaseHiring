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
- Assumption: leaving ends your key, and joining again makes a new participant, because it is the simplest rule, change it in `backend/src/incidents/store.ts`.
- Assumption: closing a tab does not remove you from the participant list, because only Leave creates a "left" event, change it in `backend/src/incidents/store.ts`.
- Assumption: the list of incidents refreshes every 2 s and a request fails after 10 s, because that is quick enough without new socket topics, change it in `frontend/src/incident/config.ts`.
- Assumption: a person's location (not built yet) would come from the browser's geolocation and be optional, because the PDF allows mocked locations, change it in `frontend/src/incident/session.ts`.
- Assumption: refreshing a tab keeps you in the incident and a newly opened tab is a new person ("Duplicate tab" copies the session and is the same person), because the key lives in `sessionStorage`, change it in `frontend/src/incident/session.ts`.

## Drones and freshness

- Assumption: LIVE is 3 s or less, STALE up to 10 s, LOST after that, because healthy updates arrive every 0.5 to 1 s, change it in `frontend/src/incident/freshness.config.ts` (planned).
- Assumption: attitude, battery and flight status follow the drone's freshness badge, because they carry no timestamp of their own, change it in `frontend/src/incident/droneView.ts` (planned).
- Assumption: unknown telemetry fields are listed as "other data" and missing ones show a dash, because the PDF says the product must not depend on the fixed field set (FR-3.3), change it in `frontend/src/incident/droneView.ts` (planned).
- Assumption: video is LIVE only while frames advance, because a frozen picture must not look live, change it in `frontend/src/incident/freshness.config.ts` (planned).
- Assumption: participants watch drones but do not fly them from the incident page, because the control panel already does that, change it in `frontend/src/pages/IncidentPage.tsx` (planned).

## Pins and chat

- Assumption: "sharing and pointing at places" means pins and messages, optionally tagged with a drone, because no screen or file sharing is described to us, change it in `backend/src/incidents/store.ts` (planned).
- Assumption: any participant can remove any pin, and the removal is recorded, because teams share one picture, change it in `canRemovePin()` in `backend/src/incidents/store.ts` (planned).
- Assumption: a private message is seen only by its sender and recipients, also in review, because that is what private means, change it in `canSee()` in `backend/src/incidents/store.ts` (planned).
- Assumption: messages and pins cannot be edited, and text is limited to 500 characters (pin labels 80), because the record should stay honest and small, change it in `backend/src/incidents/config.ts` (planned).

## History and review

- Assumption: drone positions are recorded once per second while an incident is active, because that is enough to replay movement, change it in `backend/src/incidents/config.ts` (planned).
- Assumption: the record holds what the backend actually delivered, so dropped telemetry shows as a gap, because it should match what people could see, change it in `backend/src/incidents/recorder.ts` (planned).
- Assumption: review does not replay video, because the clip loops and recording it is out of scope, change it in `frontend/src/pages/ReviewPage.tsx` (planned).
- Assumption: anyone can review a closed incident's public record, and private messages need that participant's key, because there are no accounts, change it in `backend/src/incidents/router.ts` (planned).
- Assumption: all data is lost when the backend restarts, because the starter is in-memory and a database is not allowed, change it in `backend/src/incidents/store.ts` (planned).

## Devices

- Assumption: the target is desktop Chrome, with a simple stacked layout on narrow screens, because the real device requirements are unknown, change it in `frontend/src/styles.css`.
