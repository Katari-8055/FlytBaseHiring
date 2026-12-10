# Decisions

Changes and simplifications agreed for the Live Incident Response work.

| # | Decision | Why | Step | Status |
|---|---|---|---|---|
| 1 | Each participant gets their own socket topic. The server filters events per participant and does not retain them. The `Subscribe` handler checks the participant's secret key before allowing a subscription to a participant topic. | Any browser can currently subscribe to any topic, so without the check anyone could read private messages. | 1A | Built |
| 2 | `join` also returns a secret key for that participant. The browser keeps it in `sessionStorage` only, never in the DOM, `data-*` attributes, logs or URLs. A retried join with the same idempotency key returns the same key. | Participant ids are visible to everyone, so an id cannot prove who is asking. No accounts or new library needed. | 1A | Built |
| 3 | The `socket-drop` fault takes an optional `deviceId`. Without it, behaviour is unchanged. | Lets us drop one drone's telemetry and check that only that drone goes stale. | 1B | Built |
| 4 | `socket-client.ts` remembers an optional key per topic and sends it on the first subscribe and on every reconnect. Telemetry subscriptions and reconnect timing stay unchanged. | Without it a reconnecting participant would be refused. | 1A | Built |
| 5 | `clientId` is a secret like the key: it is never in participant data, events or the DOM. | Join with a matching `clientId` returns that participant's key. | 1A | Built |
| 6 | `leave` and `end` need the secret key (header `x-participant-key`) as well as `participantId`. | Anyone can read participant ids. | 1A | Built |
| 7 | The snapshot is sent on the participant topic right after the key check. | Snapshot and live events share one ordered connection, so nothing slips between them, and a reconnect catches up by itself. | 1A | Built |
| 8 | Freshness is judged from the time inside the telemetry (the older of position and heartbeat), on the server's clock. | The server replays old values on subscribe, so arrival time would make them look live. | 1B | Built |
| 9 | Video is judged by new frames, in the label and in the player's reconnect. | The video clock can keep running over a stuck picture. | 1B | Built |
| 10 | Someone who may not see an event receives a `hidden` event with the same `seq`, carrying no author or content. | `seq` stays gap-free for everyone, so 1D can treat any gap as lost data. | 1C | Built |
| 11 | One file (`visibility.ts`) decides who reads what, for live events, the socket snapshot and `GET /:id`. Without a key, `GET /:id` returns public things only. | A rule written three times would drift and leak. | 1C | Built |
| 12 | The client chooses the id of every pin and message; the same id from the same person returns the first one, from another person is refused (409). | Retries and double-clicks cannot duplicate, and nobody can read another's message by guessing its id. | 1C | Built |
| 13 | The browser applies events strictly in `seq` order. Early ones wait; a gap, or a reconnect, triggers `GET /:id/events?afterSeq=N`. | One rule covers late join, reconnect and lost delivery. | 1D | Built |
| 14 | Drone freshness changes are written into the incident history by the backend, with the same limits the browser uses (`FRESHNESS_LIMITS` in `protocol`). | The review must show what happened even if nobody was watching. | 1D | Built |
| 15 | Review is a panel inside the Cockpit. The browser keeps each incident's key in `sessionStorage` so private messages stay reviewable. | No UI redesign, no accounts. | 1D | Built |
| 16 | Security design: invite token (join only), owner key (end, read the record), participant secret key (that person's live data), review token (read the closed record). All are long random strings. Secret keys live in `sessionStorage` only and are never in the DOM, `data-*`, logs or URLs; invite and review tokens are masked in the request log. | The link must be easy to pass on without giving anyone more than joining that one incident. | Stage 1 | Built |
| 17 | Five freshness states with one set of limits in `protocol/src/freshness-config.ts`, served at `GET /api/config/freshness`, judged on a 0.5 s clock. Replaces the three states of decision 14. | Requirement 8.1; tests can compute what the screen should say. | Stage 1 | Built |
| 18 | The backend announces which attributes each device sends on a `meta/attributes` topic, and the browser subscribes to any it does not know. | FR-3.3: no fixed field list, and the socket has no wildcard. | Stage 1 | Built |
| 19 | Presence comes from the participant's own socket subscription, with a 2 s grace. Server pings every 4 s with an 8 s timeout. | A 5 s timeout showed a busy page as disconnected. | Stage 1 | Built |
| 20 | Location moves are sent live to everyone, but written to the record only after 10 m of movement. | The record stays readable. | Stage 1 | Built |
| 21 | When an incident ends, the server closes every participant topic and the browser wipes what was shared. | "Live access is gone" (FR-1.5). | Stage 1 | Built |
| 22 | Testing with more than one user needs one browser per user: Chrome's offline emulation reaches every context in the same browser. | Found by hand: cutting one user off also dropped the others. | Stage 1 | Rule for the tester |
