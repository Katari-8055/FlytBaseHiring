# Matrix results

Run by `tester/run-matrix.mjs` on 2026-12-11T01:26 UTC. The tester is told nothing about the flags.

## Final run with all 22 bugs: stopped early

The table below is the first run (the 16 original bugs). A second run with 38 scenarios and all 22 bugs was stopped
before it finished, to save time.

- Nothing on: HEALTHY, 38 of 38 passed.
- Caught again (11): double_join, early_success, wrong_drone_data, video_mismatch, frozen_live, stale_looks_live,
  pin_twice, reconnect_dupes, history_order, dm_leak, ended_still_open.
- **Not proven by a matrix run (6):** receipt_early, request_stuck, warning_hidden, slow_keeps_video, photo_dropped,
  summary_outdated. Their scenarios pass with no bug on, but have not been run with these bugs on. The "caught by"
  column for them in WALKTHROUGH.md is what we expect, not what we measured.

| bug | level | requirement | caught? | which scenario caught it (first failed check) | evidence | inconclusive | seconds | false alarms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| double_join | 1 | FR-1.3 | yes | L1-02: there is exactly one Priya on screen<br>L1-03: Priya is not listed twice | tester/results/matrix-2026-12-10T22-31-06-758Z/run-01/L1-02/attempt-2 | - | 645 | none |
| early_success | 1 | FR-4.2, FR-4.3 | yes | L1-06: a message that is still on its way is not shown as done | tester/results/matrix-2026-12-10T22-31-06-758Z/run-02/L1-06/attempt-2 | - | 675 | none |
| wrong_drone_data | 2 | FR-3.2 | yes | L2-01: everything shown for Drone 2 is its own<br>L2-02: the last selection is shown completely<br>L2-07: no label contradicts the age of the data<br>L2-11: it reads Unavailable | tester/results/matrix-2026-12-10T22-31-06-758Z/run-03/L2-01/attempt-2 | L3-06 | 745 | none (L3-06 flaky once: app clock sync, since fixed) |
| video_mismatch | 2 | FR-3.2 | yes | L2-03: the player connects to the selected drone’s stream<br>L2-11: the video tile does not show another drone under its name | tester/results/matrix-2026-12-10T22-31-06-758Z/run-04/L2-03/attempt-2 | L1-01, L1-05 | 773 | none (L1-01, L1-05 flaky once: slow page load) |
| frozen_live | 2 | 8.1 | yes | L2-08: the picture is never called live while it is stuck | tester/results/matrix-2026-12-10T22-31-06-758Z/run-05/L2-08/attempt-2 | L2-10 | 664 | none (L2-10 flaky once) |
| stale_looks_live | 2 | 8.1 | yes | L2-07: no label contradicts the age of the data<br>L2-09: the label always matches how long the person has been silent<br>L3-06: only the quiet drone changes, and as the limits say | tester/results/matrix-2026-12-10T22-31-06-758Z/run-06/L2-07/attempt-2 | - | 653 | none |
| pin_twice | 3 | FR-4.3 | yes | L1-09: Priya sees the area<br>L3-01: everyone has each item exactly once<br>L3-04: all arrived before the cut<br>L3-07: Priya sees which boundary applies | tester/results/matrix-2026-12-10T22-31-06-758Z/run-07/L1-09/attempt-2 | - | 844 | none |
| reconnect_dupes | 3 | 8.3 | yes | L3-04: everyone has caught up | tester/results/matrix-2026-12-10T22-31-06-758Z/run-08/L3-04/attempt-2 | - | 762 | none |
| history_order | 3 | 8.5 | yes | L3-03: the late joiner’s timeline is in order<br>L3-09: the record on screen is in order | tester/results/matrix-2026-12-10T22-31-06-758Z/run-09/L3-03/attempt-2 | - | 652 | none |
| dm_leak | 3 | FR-4.2 | yes | L3-02: the observer never gets it | tester/results/matrix-2026-12-10T22-31-06-758Z/run-10/L3-02/attempt-2 | L2-10, L3-03 | 497 | none (L2-10, L3-03 flaky once) |
| ended_still_open | 3 | FR-1.5, 8.4 | yes | L3-08: the invite link no longer answers<br>L3-09: every attempt to change the record is refused | tester/results/matrix-2026-12-10T22-31-06-758Z/run-11/L3-08/attempt-2 | L2-10, L3-03 | 686 | none (L2-10, L3-03 flaky once) |
| record_editable | 3 | FR-5.3, 8.5 | yes | L3-09: every attempt to change the record is refused | tester/results/matrix-2026-12-10T22-31-06-758Z/run-12/L3-09/attempt-2 | - | 594 | none |
| history_missing | 3 | FR-5.2 | yes | L3-09: every successful action is in the record on screen | tester/results/matrix-2026-12-10T22-31-06-758Z/run-13/L3-09/attempt-2 | L2-10 | 490 | none (L2-10 flaky once) |
| old_area_current | 3 | 6.2 | yes | L3-07: Ravi sees which boundary applies | tester/results/matrix-2026-12-10T22-31-06-758Z/run-14/L3-07/attempt-2 | L2-10 | 557 | none (L2-10 flaky once) |
| ghost_presence | 3 | FR-1.4 | yes | L2-10: and it stays that way while offline<br>L3-05: Ravi sees Chief disconnected | tester/results/matrix-2026-12-10T22-31-06-758Z/run-15/L2-10/attempt-2 | - | 545 | 1: L2-10 failed on offline video, since fixed |
| non_owner_end | 3 | FR-1.5 | yes | L1-04: choosing the owner role gives no End button | tester/results/matrix-2026-12-10T22-31-06-758Z/run-16/L1-04/attempt-2 | - | 450 | none |

**16 of 16 caught.** One false alarm and a few flaky results, from four causes, all fixed afterwards:

| cause | where | fix |
| --- | --- | --- |
| the app corrected its clock too far on a busy page | product | correct only as far as the round trip proves |
| offline video could still read Live until the socket noticed | product | "offline" from the browser means Disconnected at once |
| a tap while the map was still moving made a circle the app refused | tester | draw it again |
| a slow first page load ran out of time | tester | wait longer for the first click |

"Flaky" means it failed once and passed on the retry; it is reported as inconclusive, never as passed.
The evidence folders are in `tester/results/` on the machine that ran it (not committed).

## Several bugs at once

| bugs on | caught | each reported by | false alarms |
| --- | --- | --- | --- |
| early_success, pin_twice | both | L1-06 (early_success); L1-09, L3-01, L3-04, L3-07 (pin_twice) | none |
| frozen_live, dm_leak, ghost_presence | all three | L2-08; L3-02; L3-05 | none |

## Healthy runs

Three full runs including the 10 minute session: INCONCLUSIVE (L3-06 flaky, then fixed), HEALTHY 31/31, HEALTHY 31/31.
