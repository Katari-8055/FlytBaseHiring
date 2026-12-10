# Switchable bugs

**Private. The testing system, and anything that builds it, must never read this file.**

## How to switch them on

`BUGS` is a comma list. Empty (the default) means none.

```bash
BUGS=double_join docker compose up --build -d      # Git Bash
$env:BUGS='double_join'; docker compose up --build -d   # PowerShell
$env:BUGS=''; docker compose up -d                  # PowerShell: back to normal
```

Without Docker: set `BUGS` for the backend and `VITE_BUGS` (or `bugs: '...'` in `frontend/public/config.js`) for the frontend.
Reload the browser after switching. Restarting the backend clears all incidents.

**The tester must not fetch** `/config.js` or `/src/...`, or read `window.__config`: the browser needs the
list to behave wrongly, so those files contain it. Nothing on screen, in the API or in logs shows it.

## double_join (level 1)

- **Expected:** Join shows "Joining…" and is disabled; two quick clicks add one person.
- **Bug:** Join stays enabled and the join takes 1 s; the server skips every duplicate check.
- **Signature:** double-click Join → the same name twice in the participant list.
- **Where:** `join` in `frontend/src/incident/incident.store.ts`; `join` in `backend/src/incidents/store.ts`.
  Two places because the browser and the server each stop duplicates.
- **Side effect:** with this on, leaving and rejoining also creates a new person.

## early_success (level 1)

- **Expected:** a message says "sending…" and a pin form "Saving…" until the server answers; a refusal says "failed" / "Not saved".
- **Bug:** the message is listed as "sent" and the pin appears on the map at once; errors are thrown away.
- **Signature:** block or stop the backend, send a message or save a pin → it looks saved. Others never get it, and it is gone after a refresh.
- **Where:** `post` and its helper `showAsSaved` in `frontend/src/incident/incident.store.ts`.

## wrong_drone_data (level 2)

- **Expected:** after selecting another drone, every value in the panel belongs to that drone.
- **Bug:** heading and ID change; dock, position, numbers, freshness and "All telemetry" stay with the drone selected before.
- **Signature:** select Drone 2 → heading "Drone 2" but dock "Dock 1", position not matching Drone 2's map marker.
- **Where:** `frontend/src/components/TelemetryPanel.tsx`.

## video_mismatch (level 2)

- **Expected:** selecting a drone starts that drone's stream.
- **Bug:** the label changes, the player is never restarted, so the first drone's picture keeps playing.
- **Signature:** the title says Drone 2, the picture is Drone 1's clip; no new `/drone-2/whep` request.
- **Where:** `VideoTile` in `frontend/src/components/VideoTile.tsx`.

## frozen_live (level 2)

- **Expected:** a stopped picture reads "frozen" or "reconnecting", with a "Not live" cover.
- **Bug:** after the first frame, the badge stays "live" and no cover appears.
- **Signature:** control panel → freeze video: no new frames (the picture sticks or goes black) but it says "live".
- **Where:** `videoStatus` in `frontend/src/incident/freshness.ts`.

## stale_looks_live (level 2)

- **Expected:** a silent drone turns STALE after 3 s and LOST after 10 s, in the list, panel and map.
- **Bug:** the age of the data is ignored once something has arrived.
- **Signature:** drop one drone's telemetry → it stays LIVE with a normal marker, while "updated N s ago" keeps growing.
  The incident history (written by the backend) still records STALE and LOST.
- **Where:** `freshnessOf` in `frontend/src/incident/freshness.ts`.

## pin_twice (level 3)

- **Expected:** a new pin is listed once for everyone.
- **Bug:** everyone except the author adds an arriving pin a second time.
- **Signature:** the author sees 1 pin row, others see 2 with the same note (the two map markers sit on top of each other).
  A refresh shows 1 again.
- **Where:** `applyEvent` in `frontend/src/incident/incident.store.ts`.

## reconnect_dupes (level 3)

- **Expected:** after a reconnect the chat is exactly as before, plus what was missed.
- **Bug:** the snapshot replayed on reconnect is appended to the old messages instead of replacing them.
- **Signature:** control panel → kick sockets: old messages are listed twice (same `data-message-id`); once more per further kick.
- **Where:** snapshot branch of `receive` in `frontend/src/incident/incident.store.ts`.

## history_order (level 3)

- **Expected:** the review lists events in seq order.
- **Bug:** chat messages are moved after everything else.
- **Signature:** open Review: messages appear below "ended the incident"; `data-event-seq` goes backwards.
  Needs at least one message. The API still answers in the right order.
- **Where:** `timeline` in `frontend/src/incident/review.ts`.

## dm_leak (level 3)

- **Expected:** a private message reaches only the sender and the chosen people.
- **Bug:** the first present person who was not addressed is sent it too, live only.
- **Signature:** with three people, Asha writes only to Bo; Cy's chat shows it, marked private to Bo. Gone after Cy refreshes.
  With only two people nothing happens.
- **Where:** `onEvent` in `backend/src/app.ts`.

## ended_mutation (level 3)

- **Expected:** after the end, pins and messages are refused ("this incident has ended").
- **Bug:** they are accepted and added to the record.
- **Signature:** the screens hide the buttons at the end, so a user hits this when their live connection is down:
  refuse sockets and kick, end the incident from another browser, then send. Healthy says "failed"; with the bug the
  record has an entry after "ended the incident". A plain API call shows it too.
- **Where:** `openForPosts` in `backend/src/incidents/store.ts`.

## history_missing (level 3)

- **Expected:** the record of an ended incident includes every pin.
- **Bug:** pin events are blanked out of the history once the incident has ended.
- **Signature:** place a pin, end, open Review: no "pinned …" line. The pin itself was shown and saved.
- **Where:** `eventsAfter` in `backend/src/incidents/store.ts`.
