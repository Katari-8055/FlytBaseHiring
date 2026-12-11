# Manual tests (steps 1A to 1D)

Start the app: `docker compose up --build -d`. Cockpit: http://localhost:4010. Control panel: http://localhost:4000/dashboard.
"Asha", "Bo" and "Cy" are three separate windows (normal, private, another browser). A duplicated tab is the same person.

## 1A: incidents and people

| # | Do | Expect |
|---|---|---|
| 1 | Asha: type a name and a title, double-click **Start** | One incident, Asha listed once |
| 2 | Bo: click **Join** with the name box empty | "Type your name first", cursor in the name box |
| 3 | Bo: type a name, double-click **Join** | Both see 2 participants |
| 4 | Bo: refresh the page | Still inside as the same person |
| 5 | Bo: **Leave** | Asha sees 1 participant |

## 1B: drones and freshness

| # | Do | Expect |
|---|---|---|
| 6 | Look at the drone list, map, drone panel and video | All LIVE (video may take about 10 s at start) |
| 7 | Control panel: send a drone to take off, select it | Marker moves; panel values and "updated N s ago" change |
| 8 | Control panel: drop telemetry for Drone 2 only | Only Drone 2 goes STALE (about 3 s), then LOST (about 10 s) |
| 9 | Clear faults | Drone 2 is LIVE again |
| 10 | Control panel: freeze video | Video says frozen, telemetry stays LIVE |

## 1C: pins and chat

| # | Do | Expect |
|---|---|---|
| 11 | Asha: **Add pin**, click the map, save | Everyone sees exactly one pin, with author and time |
| 12 | Asha: open **To:**, tick Bo, send | Bo sees it, Cy does not |
| 13 | Bo: send a message tagged Drone 2 | In everyone's chat; in the drone panel only with Drone 2 selected |
| 14 | Stop the backend (`docker compose stop backend`), Asha sends | "sending", then "failed". Start it again: the incident is gone (see 20) |
| 15 | Try an empty message | Send stays disabled |

## 1D: history, late join, review, recovery

| # | Do | Expect |
|---|---|---|
| 16 | Join as Cy after pins and messages exist | Cy sees the pins and public messages, no private ones |
| 17 | Control panel: refuse sockets for 10 s, then kick; Asha sends meanwhile | "reconnecting", then "connected"; the message appears once everywhere |
| 18 | Kick sockets three times in a row | No missing or doubled messages |
| 19 | **End incident**, then **Review** | Timeline in order: joins, leaves, pins, messages, drone changes, end; Cy sees no private message |
| 20 | `docker compose restart backend` while inside an incident | "this incident no longer exists" |
| 21 | **Close**, open **Past incidents**, **Review** (same tab) | Your own private messages are there |
