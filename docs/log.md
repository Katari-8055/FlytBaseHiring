# Build log

## 1A: incidents and participants

**Built**
- Backend `src/incidents/`: in-memory store and routes to create, list, read, join, leave and end.
- A private socket topic per participant. The key is checked on subscribe; then a snapshot and live events follow on the same connection.
- Cockpit left column: incident panel (start, join, leave, end) and participant list.

**Where this differs from the Phase 0 plan**
- Starting does not join on the server (`POST /api/incidents` only creates). The Start button does create, then join.
- `leave` and `end` take `participantId` in the body **and** the secret key in a header, because ids are visible to everyone.
- No separate pages: the incident panel sits inside the existing Cockpit.
- No connected/disconnected presence: only the four requested events exist.

**Checked**
- `npm run typecheck` and `npm test`: pass (56 tests).
- Real app (`npm run dev`) in two isolated headless Chrome sessions: start, join, double-click, refresh, key not in the page, socket-kick then live events, end.
- Not checked: map and video (video autostart was off, map was still loading in the screenshot), Docker mode.

**Open for later steps**
- Private messages (1C) take a `seq` that others do not receive, which would look like a gap to the 1D gap detector. Plan: send non-recipients an empty placeholder event with the same `seq`.
- People's locations ("where the other people are" in the assignment PDF) are not in 1A to 1D yet.
