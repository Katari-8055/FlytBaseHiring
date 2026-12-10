# Test plan

What `npm run qa` tries. Generated from the scenario list in `tester/src/scenarios`. How a verdict is reached: `tester/README.md`.

- Level 1: what one user sees and does. Level 2: does the screen match the data. Level 3: several users, time and failures.
- Layers: hard checks with no AI (most), fault injection through the control API, and picture comparison for video.
- L3-11 is the 10 minute session; `qa:quick` reports it as NOT RUN.

| id | level | requirement | what the user is trying to do | expected | how it is checked |
|---|---|---|---|---|---|
| L1-01 | 1 | FR-1.2, FR-1.3, 8.4 | A person given the invite link gets in once, with only a name and a role | Priya appears exactly once, with that role, for everyone; no secret key appears in the page or address | Participant rows on Ravi’s screen compared with the API; Priya’s DOM and URL searched for her key |
| L1-02 | 1 | FR-1.3 | A hurried double-click on Join adds one person | One Priya, for everyone; the button is not clickable twice | Rows on screen and participants in the API, watched for a while after joining |
| L1-03 | 1 | FR-1.4 | Leaving and coming back keeps one entry per person | Ravi sees Priya leave, then come back, never twice | Participant rows by presence |
| L1-04 | 1 | FR-1.5, 8.4 | Only the owner can end the incident | No way for a guest to end it, on screen or through the API | Buttons on screen; API answers; incident status afterwards |
| L1-05 | 1 | 8.2 | The screen is usable on a phone, a tablet and a desktop | No sideways scrolling; key controls visible, uncovered and big enough to tap | Geometry of the controls and what is on top of them |
| L1-06 | 1 | FR-4.2, FR-4.3 (success only after confirmation) | Nothing is shown as sent or saved until the server has accepted it | While waiting: shown as on its way. After a refusal: shown as failed, never as done | Screen compared with what the observer actually received |
| L1-07 | 1 | 8.3 (loading and error states) | When the server cannot be reached, the screen says so and lets you try again | An error with a retry button; no endless spinner; retry works | Join page state |
| L1-08 | 1 | accessibility basics | Buttons and fields have names, and the keyboard can do the main things | Every control has an accessible name; Enter joins; Enter selects a drone | DOM names and keyboard result |
| L1-09 | 1 | FR-1 to FR-5 (full journey) | Start, invite, join, watch a drone, mark an area, talk, leave, end, review | Every step works and the record shows it | Screens at each step and the record at the end |
| L2-01 | 2 | FR-3.1, FR-3.2 | Label, telemetry, position and video all belong to the selected drone | Everything shown changes together and matches that drone’s own data | Panel and video tile compared with the tester’s own telemetry feed |
| L2-02 | 2 | FR-3.2 | Switching drones quickly never mixes them up | The last one clicked is shown, completely | Same-drone rule after settling |
| L2-03 | 2 | FR-3.2 (what the drone sees) | The picture is really playing, and really changes with the drone | Frames advance; the player connects to the newly selected drone’s stream and shows its picture | Frame counter, picture comparison and the stream the player asked for |
| L2-04 | 2 | FR-2.3 | Each drone is drawn on the map where its data says it is | Every marker within 5 m of a position that drone reported | Map entity coordinates against the feed |
| L2-05 | 2 | FR-3.3 | New telemetry fields appear, and missing ones break nothing | The new values appear in the drone detail; the page does not crash | Field list on screen; page errors |
| L2-06 | 2 | FR-2.3, 8.3 | A late, older reading never replaces a newer one | The screen keeps showing where the drone really is | Panel and map position after the old reading |
| L2-07 | 2 | 8.1 (drone telemetry and position) | When a drone goes quiet its data ages: Delayed, then Stale, then Disconnected | Every label matches the age of the data at every moment; the marker is not drawn as live; recovery returns to Live | Each label compared with the tester’s own measure of the data’s age |
| L2-08 | 2 | 8.1 (drone video) | A frozen picture is never presented as live | Soon after the frames stop the tile says it is not live; it says Live again only when frames move | The tile’s label compared with whether new frames are really arriving |
| L2-09 | 2 | 8.1, 6.6 (a participant goes silent) | A person whose location stops updating is shown as getting old | Live while updating; then Delayed, Stale, Disconnected at the published limits | The row’s label compared with the time since the last location sent |
| L2-10 | 2 | 8.1, 8.3 (the viewer loses connection) | When your own connection drops, nothing on your screen claims to be live | Drones, video and people stop reading Live; everything recovers | All freshness labels on Priya’s screen |
| L2-11 | 2 | 8.1 (Unavailable), FR-3.2 | A removed drone is Unavailable, not silently replaced by another | The detail still names it, marked Unavailable; no other drone’s data appears under it | Panel after removal |
| L3-01 | 3 | FR-4.3, FR-4.4, 6.2 | Everyone sees the same pins, areas and messages, each exactly once, quickly | All three screens hold the same items, once each, within 5 s | Rows and ids on every screen |
| L3-02 | 3 | FR-4.2, 6.4, 8.4 | A private or group message reaches only the chosen people | Nobody else’s screen or connection ever receives them | Every screen, every page source and the observer’s own socket traffic |
| L3-03 | 3 | FR-5.1, 6.7 | Someone who joins late sees what the others see | Chief’s picture and timeline equal Ravi’s, in order, with no gaps or copies | Both screens compared |
| L3-04 | 3 | 8.3, FR-5.1 | A connection drop in the middle of things loses, repeats and reorders nothing | Afterwards every screen holds every item once, in order, and nobody is listed twice | Rows and ids on every screen after recovery |
| L3-05 | 3 | FR-1.4, 6.6 | A person whose connection drops shows as disconnected, then comes back as the same person | Disconnected (not left) while away; connected again without a second entry; a closed page ends as disconnected | Chief’s row on Ravi’s screen and in the API |
| L3-06 | 3 | 8.1, 6.6, FR-5.2 | One drone going quiet affects only that drone, and the record says so | Only that drone ages, on both screens, matching the limits; the record holds the change | Labels against data age for every drone; record entries |
| L3-07 | 3 | 6.2 (the area changes) | When a boundary is replaced, the old one is clearly no longer in force, for everyone | One current area and one marked replaced, on every screen and map, including for a late joiner | data-area-status in lists and map |
| L3-08 | 3 | FR-1.5, 8.4 | After the owner ends it, the link is dead and nothing more can be read live or posted | All refused; guests’ screens say it ended and drop what was shared | API and socket answers; guest screens |
| L3-09 | 3 | FR-5.2, FR-5.3, 8.5 | The closed record is complete, ordered, correctly attributed and cannot be changed | Every successful action is there once, numbered without gaps, in order, by the right person; every change is refused and nothing changes | Record compared with the list of what succeeded |
| L3-10 | 3 | 8.4, FR-1.6 | Someone who was not invited can neither read nor post | All refused, with answers that reveal nothing | API and socket answers |
| L3-11 | 3 | 8.3, 8.5 (a long session stays sane) | After 10 minutes of activity the screen is still the right size and quick | Page elements and memory grow only with what was added; events arrive once | DOM size, JS memory and row counts at the start and end |
