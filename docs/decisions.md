# Decisions

Changes and simplifications agreed for the Live Incident Response work.

| # | Decision | Why | Step | Status |
|---|---|---|---|---|
| 1 | Each participant gets their own socket topic. The server filters events per participant and does not retain them. The `Subscribe` handler checks the participant's secret key before allowing a subscription to a participant topic. | Any browser can currently subscribe to any topic, so without the check anyone could read private messages. | 1A | Agreed, not built |
| 2 | `join` also returns a secret key for that participant. The browser keeps it in `sessionStorage` only, never in the DOM, `data-*` attributes, logs or URLs. A retried join with the same idempotency key returns the same key. | Participant ids are visible to everyone, so an id cannot prove who is asking. No accounts or new library needed. | 1A | Agreed, not built |
| 3 | The `socket-drop` fault takes an optional `deviceId`. Without it, behaviour is unchanged. | Lets us drop one drone's telemetry and check that only that drone goes stale. | 1B | Agreed, not built |
| 4 | `socket-client.ts` remembers an optional key per topic and sends it on the first subscribe and on every reconnect. Telemetry subscriptions and reconnect timing stay unchanged. | Without it a reconnecting participant would be refused. | 1A | Agreed, not built |
