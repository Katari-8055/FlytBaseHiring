# Switchable bugs

**Private. The testing system in `tester/` never reads this file.** (Only `tester/run-matrix.mjs` reads the flag names,
to switch the product; it passes nothing to the tester.)

## How to switch them on

`BUGS` is a comma list. Empty (the default) means none. Only backend and frontend need to be recreated.

```bash
BUGS=double_join docker compose -f docker-compose.yml up -d backend frontend          # Git Bash
$env:BUGS='double_join'; docker compose -f docker-compose.yml up -d backend frontend  # PowerShell
$env:BUGS=''; docker compose -f docker-compose.yml up -d backend frontend             # PowerShell: back to normal
```

Reload the browser after switching. Restarting the backend clears all incidents.
No route, page, log line, DOM attribute or window variable lists the flags. The backend reads the `BUGS` variable; the
frontend image writes it into its compiled JavaScript when the container starts (Vite dev mode reads `VITE_BUGS`).

## The bugs

Level 1: one user. Level 2: the screen does not match the data. Level 3: several users, time or failures.

| # | Flag | Level | Requirement | Expected | What the bug does | How a user sees it | Code |
|---|---|---|---|---|---|---|---|
| 1 | `double_join` | 1 | FR-1.3 | One person per join; button disabled while joining | Join stays clickable for 1 s and the server skips its duplicate checks | Double-click Join: the same name twice | `join` in `incident.store.ts` and in `store.ts` (browser and server each guard this) |
| 2 | `early_success` | 1 | FR-4.2, FR-4.3 | "Sending…" until the server confirms; "failed" if refused | A pin, area or message is shown as saved at once; the refusal is thrown away | Break the connection and send: it looks sent, nobody receives it | `post` in `incident.store.ts` |
| 3 | `wrong_drone_data` | 2 | FR-3.2 | Every value belongs to the selected drone | After switching, heading is new but the data is the previous drone's | Heading "Drone 2" with "Dock 1" and Drone 1's position | `TelemetryPanel.tsx` |
| 4 | `video_mismatch` | 2 | FR-3.2 | The picture changes with the selection | The player is never restarted | Title says Drone 3, picture is the first drone's | `VideoTile.tsx` |
| 5 | `frozen_live` | 2 | 8.1 | A stuck picture is Delayed, Stale or Disconnected | Stays Live once a picture has appeared | Freeze video in the control panel: still "Live" | `videoFreshness` in `freshness.ts` |
| 6 | `stale_looks_live` | 2 | 8.1 | Silent drones and people age through the states | The age of the data is ignored | Drop one drone's telemetry: stays Live with a normal marker | `liveness` in `freshness.ts` |
| 7 | `pin_twice` | 3 | FR-4.3 | Everyone sees a pin or area once | Everyone except the author adds it a second time | Author sees 1, others see 2 | `addShared` in `incident.store.ts` |
| 8 | `reconnect_dupes` | 3 | 8.3 | After reconnect the chat is as before plus what was missed | The replayed chat is appended to the old one | Kick sockets: old messages listed twice | snapshot branch of `receive` |
| 9 | `history_order` | 3 | 8.5 | The record is in `seq` order | Chat messages are moved to the end | Messages appear after "ended the incident" | `timeline` in `review.ts` |
| 10 | `dm_leak` | 3 | FR-4.2 | A private message reaches only the chosen people | One other person is sent it live | With three people, the third sees it (gone after refresh) | `onEvent` in `app.ts` |
| 11 | `ended_still_open` | 3 | FR-1.5, 8.4 | After the end: link, reading and posting are refused | They keep working | The invite link still opens the join form; a post is accepted | `viewer`, `checkSubscribe`, `invited`, `openFor` in `store.ts` (and `closePrivate` in `app.ts`) |
| 12 | `record_editable` | 3 | FR-5.3, 8.5 | Any edit of the record is refused (405) | A `DELETE` of one entry succeeds | Visible to an API caller: the entry is gone from the record | `router.ts` |
| 13 | `history_missing` | 3 | FR-5.2 | The record has every action | Pins are left out of the record | Pin something, end, open the record: no pin | `eventsFor` and `snapshot` in `store.ts` |
| 14 | `old_area_current` | 3 | 6.2 | A replaced area is marked "replaced" | It still looks current | Two current boundaries on the map | `areaStatus` in `incident.store.ts` |
| 15 | `ghost_presence` | 3 | FR-1.4 | A dropped person shows disconnected | The drop is never noticed | Close their tab: still "connected" | `setPresence` in `store.ts` |
| 16 | `non_owner_end` | 3 | FR-1.5 | Only the owner can end | Anyone may join with the role "owner" without the owner key | A guest picks "Incident owner" and gets the End button | `join` in `store.ts` |
| 17 | `receipt_early` | 3 | 6.4 | "Delivered" counts only devices that have the message | Counted as delivered to everyone at once | Send while someone is offline: it says they have it | `deliveryOf` in `delivery.ts` |
| 18 | `request_stuck` | 3 | 6.5 | The asker sees the request accepted, done or declined | The asker's screen never updates | Ask, have the drone team accept: you still see "waiting" | `applyEvent` in `incident.store.ts` |
| 19 | `warning_hidden` | 2 | FR-3.2, 6.6 | A value past its limit shows a warning | No warning from the limits is shown | Battery runs low with nothing on screen | `buildDroneView` in `droneView.ts` |
| 20 | `slow_keeps_video` | 2 | 8.3 | On a very slow connection the video pauses | The video keeps playing | Throttle the browser: video stays on | `VideoTile` |
| 21 | `photo_dropped` | 3 | FR-4.1 | Everyone gets the photo with the pin | Only the author keeps it (until they reload) | Share a photo: others see the pin only | `applyEvent` in `incident.store.ts` |
| 22 | `summary_outdated` | 2 | 7.6, 6.2 | The summary lists only boundaries in force | Replaced ones are listed too | A newcomer is told two boundaries apply | `summarise` in `summary.ts` |

Seven of the bugs are found only by watching several users or time pass (7, 8, 10, 14, 15, and 11 and 13 after the end).

## Notes

- `double_join` also means leaving and rejoining creates a new person.
- `dm_leak` needs three people; `history_order` needs at least one message; `history_missing` needs a pin.
- `early_success` needs a refused or failed send to be noticed.
