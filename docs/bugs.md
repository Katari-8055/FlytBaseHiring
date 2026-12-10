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
