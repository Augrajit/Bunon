# Deploying the new front end and its API (free tiers)

The Streamlit app (https://buunon.streamlit.app/) stays the backup and redeploys from `main` as before. The new front end
is a static site on Cloudflare Pages; its API runs on a Hugging Face Space (Docker, free CPU). Render is the fallback for
the API. Nothing here is automatic: each step needs the team's own accounts.

## 1. The API on a Hugging Face Space

1. On huggingface.co, create a **new Space**: SDK **Docker**, hardware **CPU basic (free)**, visibility public.
2. Assemble the Space folder (allow-list only; it refuses to include `data/raw`, `data/private`, `data/Documents`):
   ```
   .venv/Scripts/python.exe tools/build_hf_space.py          # writes build/hf-space/ (gitignored)
   ```
3. Push it to the Space (its git URL is on the Space page; log in with an access token when git asks):
   ```
   cd build/hf-space
   git init -b main
   git add .
   git commit -m "Bunon API"
   git remote add space https://huggingface.co/spaces/<owner>/<space>
   git push --force space main
   ```
4. In the Space's **Settings → Variables and secrets**:
   - `BUNON_API_ORIGINS` = the front end's address from step 2 (for example `https://bunon.pages.dev`);
   - optional, for live AI beyond the cache: secret `GEMINI_API_KEY` and variable `BUNON_LLM_MODE=live` (the caps of 40
     calls per visitor and 400 per day apply; the budget file resets when the Space restarts).
5. Check `https://<owner>-<space>.hf.space/health`: `ready` turns true about 30 seconds after a start (the demo plan is
   precomputed). The Space sleeps after long inactivity; the front end shows "Waking the engine" and links the Streamlit
   backup if it stays down.

**Render (fallback):** a new Web Service from this repository, runtime Docker, the same `Dockerfile`, plan Free, the same
environment variables. It sleeps after 15 minutes idle and wakes in 30–60 s.

## 2. The front end on Cloudflare Pages

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git**, pick this repository, branch `main`.
2. Build settings:
   - root directory `frontend`;
   - build command `npm ci && npm run build`;
   - output directory `dist`;
   - environment variable `VITE_API_URL` = the Space's address (for example `https://<owner>-<space>.hf.space`).
3. Deploy, then put the Pages address into the Space's `BUNON_API_ORIGINS` (step 1.4) and restart the Space.

## 3. Before each deploy

- `pytest -q` and `pytest -m sweep -k "default or factory"` (the standing merge rule); `npm --prefix frontend test`
  and `npm --prefix frontend run lint`.
- After an API change: `python -m api.export_openapi`, `npm --prefix frontend run gen:api`,
  `python tools/export_api_fixtures.py` (tests fail if the contract or the types are stale).
- The login photo and the prototype's other images are **not** shipped (their source is unconfirmed; FRONTEND_PLAN §0).

## Local run

```
.venv/Scripts/python.exe -m uvicorn api.main:app --port 8000     # API, docs at http://localhost:8000/docs
npm --prefix frontend run dev                                     # front end at http://localhost:5173 (proxies /api)
```
