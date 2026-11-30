"""One service for the host: the API under /api and the built front end (frontend/dist) at /, so the browser talks to
one origin (no CORS) and the front end's default API address ('/api') works as in development (SPEC D40).

    npm --prefix frontend run build
    .venv/Scripts/python.exe -m uvicorn api.serve:app --port 8080       # http://localhost:8080
"""
from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from api import main

DIST = Path(os.environ.get("BUNON_FRONTEND_DIST") or Path(__file__).resolve().parents[1] / "frontend" / "dist")


@asynccontextmanager
async def lifespan(_: FastAPI):
    main.boot()  # a mounted app's own start-up does not run, so the API's boot runs here
    yield


app = FastAPI(title="Bunon", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/api", main.app)
if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="frontend")
