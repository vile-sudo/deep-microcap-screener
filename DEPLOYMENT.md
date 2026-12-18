# Deployment guide

The app is one FastAPI service that serves both the API and the static
frontend, backed by SQLite by default. That means every option below is a
**single service to deploy** — no separate frontend hosting needed unless
you want it.

## Option A — Render.com (easiest, free tier available)

1. Push this repo to GitHub.
2. On Render: **New → Web Service**, connect the repo.
3. Settings:
   - **Root directory**: leave blank (repo root)
   - **Build command**: `pip install -r backend/requirements.txt && cd backend && python -m app.seed`
   - **Start command**: `cd backend && gunicorn app.main:app -k uvicorn.workers.UvicornWorker --bind 0.0.0.0:$PORT`
4. Add a **persistent disk** (Render → Disks) mounted at `/opt/render/project/src/backend/data`
   if you want the SQLite file to survive redeploys. Otherwise every
   deploy re-seeds from the bundled JSON, which is also fine if your data
   only changes via `data/companies_raw.json` in git.
5. **Accounts need a real database.** On Render: **New → PostgreSQL**
   (the free plan is fine), open it, copy the **Internal Database URL**, and
   add it to the web service as `DATABASE_URL`. Also set `ADMIN_EMAIL` and
   `ADMIN_PASSWORD` (or keep your existing `AUTH_USERNAME` / `AUTH_PASSWORD`,
   which act as the admin login). Without Postgres, sign-ups and sessions are
   wiped on every deploy.
6. Deploy. Render gives you an HTTPS URL immediately.

## Option B — Railway

1. Push to GitHub, then **New Project → Deploy from repo** on Railway.
2. Railway auto-detects the `backend/Dockerfile`. If it doesn't, set:
   - **Dockerfile path**: `backend/Dockerfile`
   - **Docker build context**: `.` (repo root — the Dockerfile needs both
     `backend/` and `frontend/`)
3. Add a volume mounted at `/app/backend/data` for persistence.
4. Railway assigns a public URL automatically; add a custom domain under
   Settings if you want one.

## Option C — Fly.io

```bash
cd screener-app
fly launch --no-deploy         # generates fly.toml, choose a region near you
```

Edit the generated `fly.toml` so the build points at the repo root with
the backend Dockerfile:

```toml
[build]
  dockerfile = "backend/Dockerfile"

[[mounts]]
  source = "screener_data"
  destination = "/app/backend/data"
```

```bash
fly volumes create screener_data --size 1
fly deploy
```

## Option D — Your own VPS (systemd + nginx)

```bash
# on the server
git clone <your-repo> /opt/screener-app
cd /opt/screener-app/backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m app.seed
```

`/etc/systemd/system/screener.service`:

```ini
[Unit]
Description=Deep Microcap Screener
After=network.target

[Service]
WorkingDirectory=/opt/screener-app/backend
Environment=DATABASE_URL=sqlite:////opt/screener-app/backend/data/screener.db
ExecStart=/opt/screener-app/backend/.venv/bin/gunicorn app.main:app -k uvicorn.workers.UvicornWorker --bind 127.0.0.1:8000 --workers 2
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now screener
```

nginx reverse proxy (`/etc/nginx/sites-available/screener`):

```nginx
server {
    listen 80;
    server_name your-domain.com;
    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

Then `certbot --nginx -d your-domain.com` for HTTPS.

## Option E — A Windows server (this project's setup)

The live site runs on a Windows machine with no Docker. `deploy/windows-server.ps1`,
run once in an administrator PowerShell, sets everything up under `C:\screener-app`
and registers three scheduled tasks (four with a [staging copy](#staging-copy)):

- **Screener Server** starts the site at boot and restarts it if it stops.
- **Screener Update** runs every 10 minutes and pulls from GitHub.
- **Screener Backup** copies the database every night (see below).

Nothing on GitHub connects to the server; the server pulls. (The earlier AWS EC2
setup, where every workflow SSH-ed in to deploy, is gone, and so are the
`AWS_HOST` / `AWS_SSH_KEY` / `AWS_SSH_USER` / `AWS_DEPLOY_PATH` repo secrets it
used, which can be deleted under Settings → Secrets and variables → Actions.)

### How a change reaches the site

Data and code travel separately:

| | Comes from | Live within |
|---|---|---|
| **Data** (everything the scheduled jobs commit) | the tip of `main` | about 10 minutes |
| **Code** (`backend/app`, `frontend`, `backend/requirements.txt`) | the `tested` branch | about 10 minutes after its tests pass |

Pushing code to `main` starts the **Tests** workflow (`.github/workflows/tests.yml`).
When it passes, the workflow moves the `tested` branch to that commit and the
server picks it up on its next update. If the tests fail, `tested` does not move:
the site keeps running the last code that passed, and keeps receiving new data.

- To see what the server did: `C:\screener-app\logs\update.log`. A line ending
  "newer code is waiting for its tests" means a code push has not passed yet.
- To put a commit live by hand (for example after fixing a data file that made
  the tests fail): run **Tests** from the Actions tab.
- To roll back: `git revert` the bad commit and push. The revert goes live once
  its own tests pass.
- After changing `deploy/windows-server.ps1`, run it again on the server (it is
  safe to re-run) so the scheduled tasks use the new copy.

### Staging copy

An optional second copy of the site on the same server, to look at a change before it
goes live. Turn it on once (any free port), in an administrator PowerShell:

    powershell -ExecutionPolicy Bypass -File "C:\screener-app\repo\deploy\windows-server.ps1" -StagingPort 8001

It lives in `C:\screener-app\staging`, is kept running by a fourth task, **Screener
Staging**, and is brought up to date by the same 10-minute update as the live site:

- **Code** comes from the GitHub branch `staging`. When there is no such branch it runs
  the newest code on `main`, tested or not.
- **Data** is always the newest on `main`, the same as the live site.
- **Its own database.** Each night it is replaced with that night's backup of the live
  one, so the same logins work and anything changed on staging is thrown away.
- **It reaches nothing outside.** Background jobs are off, and the keys for news,
  Zerodha, push notifications and GitHub are left out of its settings.
- **Every page says so**: a `STAGING` marker in the corner names the branch and commit.

To try a change: push it to the `staging` branch, wait up to 10 minutes, open
`http://<server>:8001`. The tests run on that branch too, without deploying anything.
To put it live: push the same commit to `main` and delete the `staging` branch.
`-StagingPort 0` turns the copy off; its folder can then be deleted.

### Database backup

The database (`C:\screener-app\run\backend\data\screener.db`: accounts,
watchlists, saved filters) is copied every night at 03:15 by the
**Screener Backup** task into `C:\screener-app\backups`, checked, and the newest
14 copies are kept. `C:\screener-app\logs\backup.log` has one line per night.

Those copies are on the same disk as the database. To also keep them somewhere
that survives the disk (a OneDrive folder, a second drive, a network share), run
the script once more with the folder:

    powershell -ExecutionPolicy Bypass -File .\windows-server.ps1 -BackupCopyTo "D:\screener-backups"

To restore: stop the "Screener Server" task and python in Task Manager, copy the
chosen `screener-....db` over `run\backend\data\screener.db`, start the task again.

---

## Switching to Postgres (recommended once more than one instance runs)

SQLite is fine for a single instance / low-traffic personal dashboard.
For anything with multiple app instances behind a load balancer, use
Postgres instead — no code changes needed:

```
DATABASE_URL=postgresql+psycopg2://user:password@host:5432/screener
```

(add `psycopg2-binary` to `backend/requirements.txt`), then re-run
`python -m app.seed` once against the new database.

## Keeping data fresh in production

`scripts/refresh_data.py` re-pulls quantitative fields (price, P/E, ROCE,
ROE, shareholding) from screener.in. Run it on a schedule — a cron job,
a scheduled CI job, or (if you're driving this from a Claude session) a
scheduled task that runs the refresh script and re-seeds:

```bash
python scripts/refresh_data.py && python -m app.seed
```

The qualitative research fields (business description, moat notes,
scores) are not touched by the refresh script — those are a research
step, documented in the README.

## Finding new candidates

`automation/` is a separate pipeline that runs on your own machine (Windows
Task Scheduler), not on Render — it scans NSE/BSE for new listings, sweeps
the small/mid-cap universe for names not on the board, and profiles what
prospectuses it can. See `automation/README.md` for setup. It writes
`backend/data/candidates_raw.json` and `build_stamp.json`, which is what
powers the dashboard's "Candidates queue" button — nothing it finds reaches
the board without a person deciding so.
