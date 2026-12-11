# Notes for the video

Bullet notes only, five minutes.

## Before recording

- Start the app with no bug ([RUN.md](RUN.md)). Open two browser windows and one phone-sized window.
- Have a finished tester report open from a run with `pin_twice` or `frozen_live` on (`tester/results/<time>/report.html`).
- Do not run the tester while you record the app by hand: it resets the simulator.

## Outline

| Time | Show | Say |
|---|---|---|
| 0:00 to 0:30 | the story | a fire, many organisations, nobody has the whole picture; Cockpit only for the operator's team |
| 0:30 to 1:45 | demo of the product | start, copy invite, join on the phone, drone and video, mark an area, replace it, urgent message and "Got it", end, record |
| 1:45 to 2:30 | architecture diagram (WALKTHROUGH section 1) | private topic per person, numbered record, snapshot plus events, five freshness states |
| 2:30 to 3:10 | tester design (WALKTHROUGH section 7) | truth against screen; no bug names; flaky is never a pass |
| 3:10 to 4:10 | **bug demo, about 1 minute** | below |
| 4:10 to 5:00 | matrix table, limits, next steps | all results; what is partial; two more weeks |

## The one-minute bug demo

Bug A, `frozen_live` (easy to understand):

1. Start with `BUGS=frozen_live`. Select a drone, then freeze its video in the control panel.
2. Point at the label: still "Live" over a stuck picture. "A commander would act on this."
3. Show the report: L2-08 FAILED, "labelled live N s after the last new frame", with the screenshot.

Bug B, `pin_twice` (several users):

1. Start with `BUGS=pin_twice`. Drop a pin in one window.
2. The author sees one pin; the other window sees two.
3. Show the report: L3-01 FAILED, "everyone has each item exactly once".

Say: "The tester was not told which bug was on."

## Do not forget

- Say what is partial (camera footprint, shift change, replay, nothing stored).
- Say that telemetry and video are not protected.
- Switch bugs off afterwards.
