# Deploying Bunon's new front end (one free service on Render)

The Streamlit app (https://buunon.streamlit.app/) stays the backup and redeploys from `main` as before. The new front end
and its API run as **one service** on Render's free web service, built from the `Dockerfile`:
- the API under `/api`, the built front end at `/` (`api/serve.py`), so the browser talks to one address and no CORS is needed;
- an **engine snapshot** of the demo path is computed while the image builds (`api/snapshot.py`) and loaded at boot, so
  the free tier's small CPU share does not recompute the demo (SPEC.md D40).

Nothing here is automatic: the account and the service are created by a person.

## Why Render (checked 1 Dec 2026)

Measured locally (one visitor, the whole demo path, `api/serve.py` with the snapshot): **peak memory about 150 MB**
(about 190 MB when the plan is computed from scratch, without the snapshot); ready about 1 s after the process starts.

| | Render free web service | Google Cloud Run |
|---|---|---|
| Memory | 512 MB, 0.1 CPU (render.com/pricing, render.com/docs/free) | from 512 MiB; 1 GiB comes with 0.5 vCPU |
| Idle | spins down after 15 min without traffic; the next request takes about a minute | scales to zero |
| Free limits | 750 instance hours per workspace per month; 5 GB bandwidth | 2 M requests, 360,000 GB-s, 180,000 vCPU-s per month |
| Card | not required by the docs for a free web service | a billing account (card) is required for the free tier |
| Disk | ephemeral: sessions are lost on a restart or spin-down | in-memory |

Our peak fits Render's 512 MB with more than 3x headroom, and it needs no card, so **Render**. Its 0.1 CPU is the limit:
the demo path and the three example questions are precomputed, but anything off it (a changed order, day 14, new "Ask
Bunon" questions) is computed live. Since D41 such work runs in the background: the screen shows "Recalculating" with
progress (never the previous numbers), a changed order shows its plans after the three-plan comparison (about 7 s
locally; see SPEC D41 for the time on Render) and finishes the memo afterwards, and a new question shows its steps and
says so plainly after 60 s. During the pitch, open the site a few minutes early (to wake it) and stay on the
demo path. Cloud Run is the fallback if more CPU is needed and a card is acceptable.

## The database (D47): Neon, free

Render's free disk is wiped when the service sleeps or redeploys, so orders and accounts live in Postgres on Neon.
Chosen over Supabase because Neon does not pause free projects for inactivity (Supabase pauses them after a week).
Neon's free plan (read 3 Dec 2026) is permanent and needs no card. It gives 1 GB per project and 100 CU-hours a month, and
it scales to zero after 5 minutes idle, waking in a few hundred milliseconds.

1. Sign up at https://neon.com (GitHub or email). Choose the **Free** plan.
2. **Create project:** name `bunon`, Postgres version as offered, region **AWS Asia Pacific (Singapore)** (the same
   as Render; it cannot be changed later).
3. **Branches:** keep `main` (production). Create a second branch named **`test`** (Branches → New branch, from
   `main`, while it is still empty). Tests only ever use `test`.
4. **Connection strings:** on the project dashboard choose **Connect**, pick the branch, keep **Connection pooling**
   on, and copy the `postgresql://…` string.
   - `main` → Render: service → **Environment** → add `DATABASE_URL` = that string. Save; Render redeploys.
   - `test` → your local `.env` (gitignored): `BUNON_TEST_DATABASE_URL=<the test branch string>`. Never put the main
     string in `.env`: the tests refuse to run if the test string has the main database's host.
5. After the redeploy the log shows `bunon: accounts ready (postgres)`. Log in with a demo account (below), confirm an
   order, wait 15 minutes for the service to sleep, open it again: the order is still there.

Without `DATABASE_URL` (local runs) everything stays in SQLite under `data/runtime/` as before. `run_local.bat` always
uses local SQLite, even when `.env` holds a `DATABASE_URL`: it sets `BUNON_STORAGE=local` first, so the laptop demo is fast
and works offline.

**Never give Render the `test` branch's string.** The Postgres tests refuse to run when the test branch holds a live
site's data (an unprefixed `core` schema). If that happened, put the `main` string in Render, then clean the test
branch: drop its `core` and `w_*` schemas (Neon console → SQL Editor, branch `test`:
`DROP SCHEMA core CASCADE;` and one `DROP SCHEMA "w_<id>" CASCADE;` per workspace), and run `pytest tests/test_postgres.py`.

## Demo logins (for the submission form)

| Email | Password | What it is |
|---|---|---|
| `exporter@demo.bunon.app` | `bunon-demo-2026` | The demo exporter's organisation, all exporter roles |
| `floor@demo.bunon.app` | `bunon-demo-2026` | The same exporter's floor representative |
| `factory@demo.bunon.app` | `bunon-demo-2026` | The owner of factory F1558: only its own requests |

They are created at start-up. **Reset demo** (sidebar) restores the exporter organisation to the start of the demo.
The one-click buttons ("Enter as the exporter / a factory") still need no login.

## Steps (about 15 minutes, plus a 10-15 minute first build)

1. **Account.** Go to https://dashboard.render.com/register and sign up with **GitHub** (the account that can see the
   Bunon repository). Choose the free **Hobby** workspace. No card is asked for a free web service.
2. **Service.** In the dashboard: **New → Web Service** → **Git provider: GitHub** → allow Render to see the Bunon
   repository → select it.
   - **Name:** `bunon` (the address becomes `https://bunon.onrender.com`, or a variant if taken).
   - **Branch:** `main`. **Region:** Singapore (closest to Bangladesh).
   - **Language / Runtime:** **Docker** (Render finds the `Dockerfile` at the root).
   - **Instance type:** **Free**.
3. **Secrets (Environment Variables, on the same page under "Advanced", or later under the service's Environment tab):**
   - `GEMINI_API_KEY` = the team's Gemini key. Render stores environment variable values encrypted and never shows
     them in logs or builds; do not put the key in the repository or in a file.
   - `BUNON_LLM_MODE` = `live` to let new AI questions call Gemini (capped at 40 calls per visitor and 400 per day; the
     counter resets when the service restarts or spins down). Leave it unset (`offline`) to replay only the cached
     answers, which is all the demo path and the three example questions need; offline, a new question answers
     "AI unavailable" at once.
   - `DATABASE_URL` = Neon's `main` branch connection string (above). Without it, orders are lost when the service
     sleeps.
   - Optional: `BUNON_COOKIE_SECURE` (`1`/`0`): force the sign-in cookie's Secure flag (default: on over HTTPS).
   - Optional: `BUNON_ASK_LIMIT_S` (default 60): after this many seconds a new question shows "too slow on this server"
     and keeps working in the background; `BUNON_API_WAIT` (default 3): how long a request waits before answering
     "recalculating" (D41).
4. **Health check:** Settings → **Health Check Path** = `/api/health`.
5. **Create Web Service.** The first build installs the front end and Python packages and computes the snapshot (about
   a minute of the build). Watch the log for `snapshot ... cached results`.
6. **Check:** open `https://<name>.onrender.com/api/health` (`"ready": true`), then the site itself, and walk the demo
   path once: intake → plan → round → day 2 → split → day 12 → floor count → move → send → day 26 → QC → record.
7. **Auto-deploy:** on by default; every push to `main` rebuilds (each build counts against 500 build minutes a month).

To redeploy by hand: the service's **Manual Deploy → Deploy latest commit**.

## The logo slot (one file)

The approved logo goes in **`frontend/src/brand/logo.svg`** (one SVG file; use `fill="currentColor"` if it should take the
app's text colour, or its own colours otherwise). Commit it and push to `main`; the next build uses it everywhere the
brand appears (sidebar, phone top bar, login, wake-up screen). Without the file the app shows "বুনন Bunon" as text in
its own font. The browser-tab icon is `frontend/public/favicon.svg` (a neutral placeholder today); replace it too if the
team has an icon. Drafts from the badge are in `frontend/design/` (not shipped).

## Before each deploy

- `pytest -q` and `pytest -m sweep -k "default or factory"` (the standing merge rule); `npm --prefix frontend test`
  and `npm --prefix frontend run lint`.
- After an API change: `python -m api.export_openapi`, `npm --prefix frontend run gen:api`,
  `python tools/export_api_fixtures.py` (tests fail if the contract or the types are stale).

## Local run

```
npm --prefix frontend run build
.venv/Scripts/python.exe -m api.snapshot data/engine_snapshot.pkl              # optional: as in the image
$env:BUNON_ENGINE_SNAPSHOT = "data/engine_snapshot.pkl"                         # PowerShell; optional
.venv/Scripts/python.exe -m uvicorn api.serve:app --port 8080                   # http://localhost:8080
```

Development with hot reload: `python -m uvicorn api.main:app --port 8000` and `npm --prefix frontend run dev`
(http://localhost:5173, which forwards `/api` to port 8000).
