# Gap analysis (Stage 0)

Checked on 11 Dec 2026 against [requirements.md](requirements.md). No code was changed in Stage 0.

**The tables below are the state BEFORE Stage 1.** What changed is in [After Stage 1](#after-stage-1) at the end.

How it was checked:

- **probe**: a script that used the running app with several browsers, a 390 px phone screen, and plain API calls as a stranger.
- **tester**: scenarios from `tester/` run on the healthy app earlier the same night.
- **code**: read in the source, not clicked through.

## Count

| | Done | Partial | Missing |
|---|---|---|---|
| Requirements (25) | 6 | 13 | 6 |
| Moments in section 6 (34) | 4 | 15 | 15 |

## Requirements

| ID | Status | Evidence | Fix idea | Step |
|---|---|---|---|---|
| FR-1.1 start an incident | Done | probe: Start created it and put the starter inside | - | - |
| FR-1.2 secure invite link | **Missing** | probe: address stayed `localhost:4010/` after Start; no link shown | Unguessable token, "Copy invite link" button | F2 |
| FR-1.3 get in easily | Partial | probe: name only, no install; but you pick from a public list, not a link | Opening the link asks only for a name | F2 |
| FR-1.4 who joined, left, connected, disconnected | Partial | probe: 12 s after Ravi closed the tab, Chief still saw Ravi as normal | Server tracks each participant's socket; show connected / disconnected / left | F2 |
| FR-1.5 only owner ends; live access stops | Partial | probe: Ravi (not owner) had an End button; joining after the end is refused (409) | Mark the starter as owner; token and keys stop working at the end | F2 |
| FR-1.6 one incident only | **Missing** | probe: a visitor with nothing sees every incident, all devices and the control panel link | Invite view shows only that incident; no list, no control link | F2 |
| FR-2.1 status and elapsed time | Partial | probe: "active" shown, no running time | Add a timer | F3 |
| FR-2.2 participant locations | **Missing** | probe: map has only docks and drones | Mocked location per tab, sent to server, drawn on map | F3 |
| FR-2.3 where drones are and what they see | Done | probe: four drone markers, video of the selected drone | - | - |
| FR-2.4 where the incident is, and changes | **Missing** | code: an incident has no position | Owner sets and moves an incident marker | F3 |
| FR-3.1 drones from the simulator | Done | probe: four simulated drones; control panel can add more | - | - |
| FR-3.2 everything about a drone together | Partial | probe: state, telemetry, position, video together; warnings are only 6 s pop-ups | Warnings section in the drone panel (low battery, alerts), freshness per part | F1 |
| FR-3.3 fields not fixed | Partial | code: new fields in known groups appear; a new group is never subscribed | Backend announces which groups a drone reports | F1 |
| FR-4.1 share what you see | Partial | code: pin with 80-character note, or chat; no photo | "Report" tied to a place, longer note, optional photo | F4 |
| FR-4.2 talk to everyone or some | Done | tester: public and private messages, private ones only to the chosen people | - | - |
| FR-4.3 point at place, area, thing | Partial | probe: only point pins | Areas (circle or polygon); point at a drone, person or pin | F4 |
| FR-4.4 keep context | Partial | code: pins keep place, author, time, drone; a message cannot refer to a pin or area | Messages can refer to a pin, area or drone | F4 |
| FR-5.1 late joiner catch-up | Partial | tester: late joiner gets same pins and messages; the timeline is only openable after the end | Timeline button during the incident | F6 |
| FR-5.2 full review | Partial | probe: start, joins, drone STALE/LOST, end are there; no connection, location, take-off or warning events | Record those events | F6 |
| FR-5.3 read only | Done | probe: DELETE returns 404; tester: posting after the end refused | - | - |
| 8.1 five freshness states | Partial | probe: drone went live, stale, lost (three states, other words); video has its own words; people have none | Live, Delayed, Stale, Disconnected, Unavailable from one config | F1 |
| 8.2 works on a phone | Partial | probe at 390 px: no sideways scroll, but everything but the map is squeezed into a 220 px strip | Phone layout with tabs or a bottom sheet | F7 |
| 8.3 bad networks | Partial | probe: banner and automatic reconnect work; nothing is dropped first when bandwidth is short | Let people turn video off; auto-pause on a poor link | F7 |
| 8.4 access and security | **Missing** | probe: a stranger listed incidents, read one, joined it, and still read it after the end | Token needed for every incident call; no public list for guests | F2 |
| 8.5 record integrity | Done | code: gap-free `seq` and timestamps, no edit route | - | - |

## Moments that matter

| Moment | Status | Evidence or gap | Step |
|---|---|---|---|
| 6.1 Pilot cannot see the crews | Missing | no participant locations | F3 |
| 6.1 Counting heads | Missing | same | F3 |
| 6.1 A searcher stops moving | Missing | no last-seen position or time | F3 |
| 6.1 Where is the drone looking | Partial | probe: heading wedge on the map; no camera footprint | F3 |
| 6.2 "Which tank?" | Partial | a pin marks a point, not the structure | F4 |
| 6.2 "Nobody past this line" | Missing | no lines or areas | F4 |
| 6.2 The area changes | Missing | no areas | F4 |
| 6.2 Where to set up | Partial | pin with category "access" or "info" | F4 |
| 6.2 "Search here next" | Missing | no areas or assignment | F4 |
| 6.3 Firefighter sees what the drone cannot | Partial | pin or chat; no alert to others, no photo | F4 |
| 6.3 Drone spots a person | Partial | pin with category "casualty", tagged with the drone | F4 |
| 6.3 Site staff know the building | Partial | pin note, 80 characters | F4 |
| 6.3 A view from inside | Missing | no photos | F4 (cut first) |
| 6.3 Water is rising | Missing | no photos | F4 (cut first) |
| 6.4 One to everyone | Partial | message reaches all; sender cannot see who got it | F5 |
| 6.4 One to one | Done | tester: private message | - |
| 6.4 One to a group | Done | code: tick several people | - |
| 6.4 Hands full, eyes busy | Missing | no urgent, large message | F5 |
| 6.4 Did it land? | Missing | only "sending" and "sent" | F5 |
| 6.5 "Look behind building C" | Partial | message or pin; not marked as a request to the pilot | F5 |
| 6.5 "Stay on us" | Missing | no request type | F5 |
| 6.5 Two drones, one question | Partial | request need not name a drone, but is only a chat message | F5 |
| 6.6 "Is that still true?" | Done | probe: banner "What you see is not live", data turns STALE | - |
| 6.6 The frozen picture | Done | tester: badge read frozen or reconnecting | - |
| 6.6 Drone battery low | Partial | 6 s pop-up only | F1 |
| 6.6 A participant goes silent | Missing | probe: closed tab looks the same | F2, F3 |
| 6.7 Bringing in the gas company | Partial | they can join, but there is no link to send them | F2 |
| 6.7 Hazmat lead arrives | Partial | sees pins and chat; no timeline while active | F6 |
| 6.7 Shift change | Partial | history is kept; only the starter should own it, and ownership cannot be handed over | F2 |
| 6.7 Someone leaves | Done | code and tester: Leave removes them and records it (no on-screen notice) | - |
| 6.7 It is over | Missing | probe: stranger still reads the ended incident | F2 |
| 6.8 One week later | Partial | times and authors yes; who was connected then, no. Data is lost on server restart | F6 |
| 6.8 The disputed order | Partial | ordered and timed record; no record of who received it | F5, F6 |
| 6.8 Learning from it | Missing | no way to step through what was known at each point | Stage 5 or known gap |

## Where our assumptions conflict with the requirements

| We assumed or built | The requirements say | Step |
|---|---|---|
| Three drone states: live, stale, lost; video has its own set | Five states, one set of thresholds (8.1) | F1 |
| A new telemetry group must be added to a fixed list | Fields are not fixed (FR-3.3) | F1 |
| Any participant can end | The incident owner ends it (FR-1.5) | F2 |
| Join by picking from a list | Secure link passed on through any channel (FR-1.2) | F2 |
| Anyone can review an incident's public record | Outsiders lose access when it ends (6.7, 8.4) | F2 |
| Every visitor sees the whole Cockpit | Only that incident (FR-1.6) | F2 |
| Closing a tab changes nothing | Show disconnected (FR-1.4) | F2 |
| Location "not built yet", optional | Everyone sees where participants are (FR-2.2) | F3 |
| Sharing means pins and messages | Share what you see; point at areas and things (FR-4.1, 4.3) | F4 |
| Pins cannot change | Areas can be replaced, old one clearly no longer applies (6.2) | F4 |
| History holds no location or connection changes | It must (FR-5.2) | F6 |
| Target is desktop Chrome | Genuinely usable on a phone (8.2) | F7 |

## Fix plan (steps F1 to F7 map to Stage 1 items in `progress.md`)

Times are rough and include tests, docs and a commit.

| Step | Goal | Main files | Tests | Time |
|---|---|---|---|---|
| F1 | Five states from one config: drones, video, own connection. Warnings in the drone panel. Unknown groups shown | protocol, `incident/freshness*`, `incidents/watcher.ts`, TelemetryPanel, DeviceList, map | each boundary; viewer disconnected; removed drone | 1.5 h |
| F2 | Invite token and link, owner-only end, link and keys dead after end, connected / disconnected / left | `incidents/store.ts`, router, socket, IncidentBar, ParticipantList | wrong token refused; non-owner end refused; presence on socket drop | 2 h |
| F3 | Participant locations (mocked) with freshness, incident marker, elapsed time | store, router, CesiumMap, new location helper | location visible to others; goes Delayed then Stale | 1.5 h |
| F4 | Areas (replace marks old one), point at a thing, messages refer to them | protocol, store, map, PinTools | replaced area marked; context kept | 2 h |
| F5 | Who received it, urgent message, request to the drone team | store, socket acks, ChatPanel | received list; private stays private | 1.5 h |
| F6 | Connection, location, warning and flight events in the record; timeline while active; resync | store, watcher, ReviewPanel | order, completeness, read only | 1.5 h |
| F7 | Phone layout; video can be paused on a weak link | styles, VideoTile | layout check at 390 px | 1 h |

After that: bugs adjusted and added (1.5 h), tester updated for the new behaviour (3 h), matrix run (3 h or more, mostly waiting), notes (0.5 h). **Total about 19 hours.**

## What to cut if time runs short

In this order: AI judge (already off), photos (6.3 "view from inside", "water rising"), phone polish beyond a usable layout, bug `history_missing`-style extras (13 to 15), "going further" ideas.
Also cheap to trim: draw areas as circles only (F4), "received" without "read" (F5), skip the video pause in F7.
Never cut: F1, F2, F6, the tester, the matrix run.

## A limit to state openly

The starter kit has no accounts, so drone telemetry, video and the control panel stay open to anyone who can reach the server.
F2 protects everything about the **incident** (record, people, pins, messages, locations) and hides the operator's screens from invited guests. Protecting telemetry and video would need operator login, which the requirements put out of scope.

## What already exists from earlier work

- 12 switchable bugs. In Stage B: rename `ended_mutation` to cover `ended_still_open`, add `record_editable`, `old_area_current`, `ghost_presence`.
- The tester (26 scenarios). It must be updated after F1 and F2, because joining and the state names change.

## After Stage 1

All of FR-1.1 to FR-5.3 and 8.1, 8.4, 8.5 are built and covered by unit tests; the main paths were also driven in real browsers.

Still Partial:

| ID | What is left |
|---|---|
| FR-4.1 share what you see | note only, no photo (Stage 5.5) |
| 8.3 bad networks | reconnect and catch-up work; video is not paused first on a poor link (Stage 5.4) |
| 6.4 Did it land / urgent | Stage 5.1 |
| 6.5 requests to the drone team | Stage 5.2 |
| 6.6 low battery warning | warnings show in the drone panel when the simulator sends them; threshold warnings are Stage 5.3 |
| 6.1 where the drone is looking | heading only, no camera footprint (known gap) |
| 6.7 shift change | ownership cannot be handed to someone else (known gap) |
| 6.8 learning from it | no step-through replay (known gap) |
