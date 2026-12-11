# How to run it

All commands are run from the repository root. They are written for bash (Git Bash on Windows).
PowerShell forms are shown where they differ.

You need Docker, Node 22 or newer, and Google Chrome.

## 1. Start the app

```bash
docker compose -f docker-compose.yml up -d --build
curl localhost:4000/api/health      # wants: "simulator":"connected" and "video":"up"
```

- Cockpit: <http://localhost:4010>
- Simulator control panel: <http://localhost:4000/dashboard>

`-f docker-compose.yml` starts the production images. Plain `docker compose up --build -d` (or `docker compose watch`)
also works and gives the live-reload development setup, but it is heavier for the test browsers.

## 2. Start it with a bug switched on

The flag names are in [bugs.md](bugs.md).

```bash
BUGS=pin_twice docker compose -f docker-compose.yml up -d --force-recreate --no-deps backend frontend
BUGS=pin_twice,dm_leak docker compose -f docker-compose.yml up -d --force-recreate --no-deps backend frontend
```

PowerShell:

```powershell
$env:BUGS = "pin_twice"; docker compose -f docker-compose.yml up -d --force-recreate --no-deps backend frontend
```

Reload any open browser tab afterwards.

## 3. Switch all bugs off again

```bash
BUGS= docker compose -f docker-compose.yml up -d --force-recreate --no-deps backend frontend
```

PowerShell:

```powershell
Remove-Item Env:BUGS; docker compose -f docker-compose.yml up -d --force-recreate --no-deps backend frontend
```

## 4. Run the tester

```bash
npm install --prefix tester     # once
npm run qa                      # everything, including the 10 minute session (about 20 minutes)
npm run qa:quick                # without the long session (about 11 minutes)
npm run qa:quick -- -- --only=L1-01,L3-02    # chosen scenarios
```

The last line printed is the verdict: `HEALTHY`, `UNHEALTHY` or `INCONCLUSIVE`.
The report is `tester/results/<time>/report.html`.

Do not use the app by hand while the tester runs: it resets the simulator and injects faults.

## 5. Run the matrix

```bash
node tester/run-matrix.mjs --healthy=3                    # three full runs with nothing on (about 1 hour)
node tester/run-matrix.mjs --all --save                   # one run per bug, written to docs/matrix-results.md
node tester/run-matrix.mjs --together="pin_twice,dm_leak;frozen_live,ghost_presence,history_order"
```

The runner restarts the backend and frontend for every run and leaves them with no bug on at the end.
If you stop it half way, run step 3.

## 6. Unit tests

```bash
npm install          # once
npm run typecheck
npm test
```
