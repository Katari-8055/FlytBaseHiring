# Walkthrough

A plain-English tour of what was built, how it works, how it is tested, and what was left out.

## 1. The whole thing on one page

```
  browser (Ravi, owner)   browser (Priya)   phone (Chief)
        |    ^                 |    ^            |    ^
   HTTP |    | socket.io       |    |            |    |       actions go UP by HTTP,
        v    |                 v    |            v    |       news comes DOWN by socket
  +------------------------------------------------------+
  |  backend  :4000   (Express + socket.io)              |
  |    incidents/   rules, record, access, presence      |
  |    socket/      topics; private topics need a key    |
  |    control/     control panel API and faults         |
  +------------------------------------------------------+
        ^ telemetry                         | asks for streams
        |                                   v
  simulator (seeded, deterministic)     MediaMTX video :8889 ----> browsers (WebRTC)

  tester/ (separate)  ---- real browsers ----> :4010
                      ---- HTTP, socket, control API ----> :4000
```

| Folder | What is in it |
|---|---|
| `protocol/` | every shared type, topic name, limit and warning rule |
| `backend/` | the incident rules and the record; relays telemetry |
| `frontend/` | the Cockpit screen; it displays and asks, it never decides |
| `simulator/` | pretend drones and docks (unchanged apart from small additions) |
| `tester/` | the testing system; imports nothing from the product |

Storage is in memory. A backend restart forgets all incidents.

## 2. Getting in

```
Start incident --> ownerKey (secret, owner's tab) + inviteToken (the link)
Open /join/<inviteToken>, type a name, pick a role
              --> participantId (public) + key (secret, this tab only)
Subscribe {org}/incident/<id>/participant/<participantId> with the key
              --> your own private channel
```

| Secret | Lets you | Dies when |
|---|---|---|
| invite token | join this one incident | the incident ends |
| participant key | read and post as that person | you leave, or it ends |
| owner key | end it, read the closed record | server restarts |
| review token | read the closed record only | server restarts |

Secrets are long random strings. They are kept in `sessionStorage`, never in the page or in logs.

## 3. How information reaches everyone

```
1. A browser sends an action:    POST /pins {id: chosen by the browser, ...}
2. The server checks the key, stores it, and makes an event:
      {id, seq, type, actorId, actorName, at, payload}
      seq starts at 1 in each incident and has no gaps
3. The server sends the event to each member's private topic,
   filtered for that member.
4. The browser applies events strictly in seq order.
```

- **Late joiner:** gets a *snapshot* (everything so far, with `lastSeq`) as the first message on their topic, then live events.
- **Gap or reconnect:** if event 12 arrives while the browser has 10, it keeps 12 aside and asks `GET /events?afterSeq=10`.
- **No duplicates:** anything with `seq <= lastSeq` or a known id is skipped.
- **Private messages:** others receive a `hidden` event with the same `seq`, so their numbering still has no gaps.
- **Success:** the screen says "sent" only after the server answers. A retry uses the same id, so it cannot create two.

## 4. Freshness: the five states

| State | Meaning here | Drone telemetry limit | Drone video | Person's location |
|---|---|---|---|---|
| Live | updating as expected | up to 3 s old | new frames | recent |
| Delayed | behind | up to 6 s | | |
| Stale | old, last value shown and marked | up to 15 s | | |
| Disconnected | source or viewer lost the connection | over 15 s, or you are offline | | |
| Unavailable | never existed, removed, or not provided | | video off | no location |

The exact limits live in one file, `protocol/src/freshness-config.ts`, and are served at `GET /api/config/freshness`.

- Age is measured from the **time written inside the data**, not from when it arrived, because the server replays old values to new subscribers.
- A clock on the page ticks every 0.5 s, so data that **stops** arriving still ages.
- Video is judged by **new frames**, because a video clock can run on over a stuck picture.
- Each source ages on its own: one quiet drone never changes another.

## 5. Requirements, one by one

| ID | State | How |
|---|---|---|
| FR-1.1 start | Done | Start form; the starter is the owner |
| FR-1.2 secure invite | Done | `/join/<long random token>` with a Copy button |
| FR-1.3 easy entry | Done | name and role, no account, no install |
| FR-1.4 who is here | Done | joined, left, connected, disconnected, with times; from each person's own socket |
| FR-1.5 owner ends | Done | owner key needed; the end closes every private topic and kills the link |
| FR-1.6 one incident only | Done, with a limit | incident data is protected; drone telemetry and video are open (no operator login) |
| FR-2.1 status, elapsed | Done | in the incident panel |
| FR-2.2 where people are | Done | browser location, or a simulated walk if refused |
| FR-2.3 drones and view | Done | map markers and video of the selected drone |
| FR-2.4 incident location | Done | anyone can set it; every change is recorded |
| FR-3.1 simulator | Done | starter-kit simulator |
| FR-3.2 all about a drone | Done | one panel: state, telemetry, position, video, warnings, each with its freshness |
| FR-3.3 fields not fixed | Done | every field that arrives is listed; new groups are announced and subscribed |
| FR-4.1 share what you see | Done | pin with note and optional photo; messages |
| FR-4.2 everyone or some | Done | public, one person or a group, enforced by the server |
| FR-4.3 place, area, thing | Done | pins, circle and polygon areas, pins tied to a drone |
| FR-4.4 keep context | Done | who, when, incident location, author location, drone position |
| FR-5.1 catch up | Done | snapshot, "What has happened so far", and a summary |
| FR-5.2 full review | Done | people, connections, locations, drones, everything shared, simulator actions |
| FR-5.3 read only | Done | no edit route; PUT, PATCH, DELETE answer 405 |
| 8.1 five states | Done | section 4 |
| 8.2 phone | Done | tabs for Map, Incident, Drones, Chat |
| 8.3 bad networks | Done | reconnect, catch-up, resend; video pauses first when slow |
| 8.4 access | Done, with the same limit as FR-1.6 |  |
| 8.5 record integrity | Done | ordered by `seq`, timestamped, read only |

### The moments in section 6

| Moments | State | Notes |
|---|---|---|
| 6.1 crews, counting heads, searcher stops | Done | people on the map; "not moved for ..." in the list |
| 6.1 where the drone looks | **Partial** | heading only, no camera footprint |
| 6.2 tank, line, changing area, set-up point | Done | pins and areas; a replaced area is marked |
| 6.2 "search here next" | **Partial** | labelled areas, but no assignment to a team |
| 6.3 firefighter, site staff, rising water | Done | pin, photo, urgent message |
| 6.3 person on a roof, view from inside | **Partial** | no thermal camera in the simulator; photos, not live phone video |
| 6.4 all five | Done | delivery counts and "Got it" |
| 6.5 look behind C, two drones | Done | request queue; a request may name a place without a drone |
| 6.5 "stay on us" | **Partial** | it can be asked; flying is out of scope |
| 6.6 all four | Done | freshness, low battery warning |
| 6.7 gas company, hazmat lead, leaving, closing | Done | link, summary, "left" |
| 6.7 shift change | **Partial** | the owner key cannot be handed over |
| 6.8 disputed order | Done | ordered record with acknowledgements |
| 6.8 a week later, training walk-through | **Partial** | lost on server restart; no step-through replay |

## 6. The extras

| Extra | How it works |
|---|---|
| Did it land | each recipient's browser confirms receipt; the sender sees "delivered to 1 of 3" |
| Urgent message | covers the top of the screen until "Got it"; the acknowledgement is recorded |
| Drone team requests | tied to a drone or place; the drone operator or owner accepts, finishes or declines |
| Warnings | rules in `protocol` (for example battery below 30 %) applied to any telemetry field |
| Slow connection | three round trips over 2.5 s in a row pause the video; "Show video anyway" overrides |
| Photos | shrunk in the browser to 480 px; the server accepts only small JPEG or PNG |
| Summary | boundaries in force, open requests, drones, people, in one fold-out |

## 7. How the tester decides what is correct

**Truth against screen.** The tester never asks the screen whether the screen is right.

| Truth comes from | Screen comes from |
|---|---|
| its own socket on the telemetry topics | `data-testid` and `data-*` attributes |
| joining the incident itself as an extra participant | frames read from the video player |
| the HTTP API and the control API | element positions and screenshots |
| the published limits (`/api/config/...`) | |

A finding is a mismatch, or a broken rule stated by meaning. Examples:

- "A drone whose newest data is 5 s old must not read Live." (Not "the label must say Delayed at second 5".)
- "Every pin appears exactly once on every screen."
- "A message to Priya never reaches the observer's socket."

```
for each scenario:
    reset the simulator, clear faults
    open fresh browsers, start a fresh incident
    act as users; inject faults through the control API
    check rules, waiting on conditions (no fixed sleeps for the app)
    if it did not pass: run again, up to 3 times, with a trace
```

| Result | Meaning |
|---|---|
| PASSED | passed first time |
| FAILED | failed every time: a product problem |
| INCONCLUSIVE | passed only sometimes ("flaky"), or the environment failed, or the rule could not be tried. Never counted as passed |

Three layers: (1) hard rules with no AI; (2) fault scenarios; (3) a judge for what rules cannot decide, which compares
video frames. An optional model call exists, is **off by default**, was **never used**, and can only turn a pass into
"inconclusive".

The tester never reads the bug flags, `docs/bugs.md` or product source. Only the matrix runner knows what it switched on,
and it hides that from the tester's environment and folder names.

## 8. The bugs, and which check catches each

| # | Flag | What goes wrong | Caught by |
|---|---|---|---|
| 1 | double_join | double-click adds you twice | L1-02, L1-03 |
| 2 | early_success | looks sent before the server answers | L1-06 |
| 3 | wrong_drone_data | new name over the old drone's data | L2-01, L2-02 |
| 4 | video_mismatch | picture does not follow the selection | L2-03 |
| 5 | frozen_live | stuck video still reads Live | L2-08 |
| 6 | stale_looks_live | silent drones and people read Live | L2-07, L2-09, L3-06 |
| 7 | pin_twice | others see a pin twice | L3-01 |
| 8 | reconnect_dupes | old messages again after reconnect | L3-04 |
| 9 | history_order | record out of order | L3-09, L3-03 |
| 10 | dm_leak | a third person gets a private message | L3-02 |
| 11 | ended_still_open | link and posting work after the end | L3-08 |
| 12 | record_editable | an entry can be deleted | L3-09 |
| 13 | history_missing | pins missing from the record | L3-09 |
| 14 | old_area_current | replaced area still looks current | L3-07 |
| 15 | ghost_presence | dropped person still "connected" | L3-05 |
| 16 | non_owner_end | a guest can become owner and end it | L1-04 |
| 17 | receipt_early | "delivered" before it is | L3-12 |
| 18 | request_stuck | asker never sees the answer | L3-13 |
| 19 | warning_hidden | no low battery warning | L2-12 |
| 20 | slow_keeps_video | video keeps playing on a slow link | L2-13 |
| 21 | photo_dropped | others do not get the photo | L3-14 |
| 22 | summary_outdated | summary counts replaced boundaries | L3-15 |

The measured results are in [matrix-results.md](matrix-results.md). Each bug is a small `if (bug('name'))` branch;
search the source for the flag name. Details in [bugs.md](bugs.md).

## 9. Simplifications and assumptions

Full list with the file to change: [assumptions.md](assumptions.md). Not built: [known-gaps.md](known-gaps.md).
The ones a reviewer is most likely to ask about:

- No accounts. Roles are self-declared, except that "owner" needs the owner key.
- Incident data is protected; telemetry, video and the control panel are open.
- In memory only.
- One server process; no scaling work.
- The map is not verified pixel by pixel; the tester reads a hidden list of what the map draws.
- The tester runs in installed Chrome only, not on real phones or other browsers.

## 10. Twenty questions a reviewer might ask

1. **Why one private topic per person?** So the server can filter. With a shared topic every browser would receive private messages and merely hide them.
2. **How do you stop someone subscribing to another person's topic?** The subscribe handler checks that person's secret key. Participant ids are public, so an id proves nothing.
3. **Why a `seq` number and not timestamps?** Two events can share a millisecond, and clocks differ. A gap-free number shows both order and loss.
4. **What happens to a private message in others' history?** A `hidden` event with the same number, no author and no text.
5. **How do retries avoid duplicates?** The browser chooses the id before sending; the server returns the first item for a repeated id.
6. **How do you know data is stale if nothing arrives?** A 0.5 s clock compares now with the time inside the last data.
7. **Why not use arrival time?** The server replays the last value to new subscribers, which would make old data look new.
8. **What if a laptop's clock is wrong?** The page measures the difference from the server, and corrects only as much as the round trip proves.
9. **How can a frozen video look live?** The player's clock keeps going. So frames are counted.
10. **What cuts off access at the end?** The invite token and keys stop working, topics are closed, and browsers wipe what was shared.
11. **How does the tester know the right answer?** From channels the screen does not control: its own socket and the API, plus published limits.
12. **Could the tester be tuned to the bugs?** It contains no bug names and reads no flags. Scenarios are user journeys and general rules. It was written by the same agent that wrote the bugs, which is the honest weakness: an outside bug set would be a better test.
13. **How do you handle flakiness?** Wait for conditions, give time limits a margin, retry up to 3 times, and report "flaky" as inconclusive.
14. **What did flakiness actually come from?** A busy page's clock estimate, a map still moving when tapped, slow first loads, and jittered delayed messages. Two were product bugs.
15. **Why does Priya need their own browser in some tests?** In Chrome, taking one context offline affects every context of the same browser.
16. **What does a full run cost?** No paid calls. About 20 minutes, mostly the 10 minute session and fault windows.
17. **Why is the AI judge off?** Every rule so far can be decided by data. Pixel differences answer "is the video moving".
18. **What would break first at scale?** The in-memory store, one process, and one socket event per person per change.
19. **What is the biggest security gap?** No operator login: telemetry, video and fault injection are open to anyone who reaches the server.
20. **What would you do next?** Persist the record, operator login, ownership handover, replay, and run the tester on real phones and Safari.
